import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setImmediate as tick } from "node:timers/promises";
import { gzipSync } from "node:zlib";
import { segment } from "../../scripts/roads/model.mjs";
import { assetsPending } from "../../drive/drive-assets.ts";
const { roadPages } = await import("../../drive/roads/pages.ts");

function pendingTile(t) {
  const id = "3504-1736";
  const data = [segment(6, -42, 0, 42, 0, 64)];
  const digest = createHash("sha256")
    .update(JSON.stringify(data))
    .digest("hex");
  const packets = new Map([
    ["./lanes/" + id + ".bin", data],
    ["./roads/v2/" + id + ".bin", [2, digest, 1, [[0, 2, 1, 69]], [], [], []]],
    ["./roads/w1/" + id + ".bin", [1, id, [[16200, 16384, 500, 0, 1]]]],
  ]);
  const gate = Promise.withResolvers(),
    jobs = [];
  let supplies = 0,
    paints = 0;
  t.mock.method(globalThis, "fetch", async (url, { signal }) => {
    if (!packets.has(url)) return new Response(null, { status: 404 });
    supplies++;
    await gate.promise;
    signal.throwIfAborted();
    return new Response(gzipSync(JSON.stringify(packets.get(url))));
  });
  const pages = roadPages(
    () => paints++,
    (job) => jobs.push(job),
  );
  t.after(() => {
    pages.dispose();
    gate.resolve();
  });
  const here = () => pages.around(64, 64, true);
  const away = () => pages.around(64, -320, true);
  async function deliver() {
    gate.resolve();
    const start = performance.now();
    while (assetsPending() && performance.now() - start < 4000) await tick();
    assert.equal(assetsPending(), false);
    await Promise.all(jobs);
    await tick();
  }
  return {
    here,
    away,
    deliver,
    paints: () => paints,
    supplies: () => supplies,
  };
}

test("離れた区画への着信は現在の道を作り直さず、再訪すると取得済みの補足が使える", async (t) => {
  const tile = pendingTile(t);
  assert.equal(tile.here().near.size, 0);
  tile.away();
  await tile.deliver();
  assert.equal(tile.paints(), 0);
  assert.equal(tile.away().near.size, 0);
  const { near, foot } = tile.here();
  assert.equal(near.size, 1);
  assert.equal([...near][0][6].dm, 69);
  assert.equal(foot.size, 1);
  assert.equal(tile.supplies(), 3);
});

test("応答より先に同じ区画に戻ったら到着時に描画し直す", async (t) => {
  const tile = pendingTile(t);
  tile.here();
  tile.away();
  tile.here();
  await tile.deliver();
  assert.ok(tile.paints() >= 2);
  assert.equal(tile.here().foot.size, 1);
  assert.equal(tile.supplies(), 3);
});

test("街灯情報も離脱中の着信では更新せず、戻った時に同じ座標を使う", async (t) => {
  const gate = Promise.withResolvers(),
    jobs = [];
  let calls = 0,
    paints = 0;
  t.mock.method(globalThis, "fetch", async (url, { signal }) => {
    if (url !== "./roads/p1/3500-1738.bin")
      return new Response(null, { status: 404 });
    calls++;
    await gate.promise;
    signal.throwIfAborted();
    return new Response(
      gzipSync(JSON.stringify([1, "3500-1738", [[0, 73063, 63674]]])),
    );
  });
  const pages = roadPages(
    () => paints++,
    (job) => jobs.push(job),
  );
  t.after(() => {
    gate.resolve();
    pages.dispose();
  });
  const here = () => pages.around(-28021.7 / 69, 24031.4 / 69, true).lights;
  assert.deepEqual(here(), []);
  pages.around(64, -320, true);
  gate.resolve();
  await Promise.all(jobs);
  await tick();
  assert.equal(paints, 0);
  assert.deepEqual(here(), [[-28021.7, 24031.4]]);
  assert.equal(calls, 1);
});
