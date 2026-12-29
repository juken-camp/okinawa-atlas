import { throughRoutes } from "../../scripts/roads/tunnel-routes.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { optionalPage } from "../../drive/roads/supplement.ts";

function pending(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const ready = Promise.withResolvers(),
    start = Promise.withResolvers(),
    finish = Promise.withResolvers();
  const payload = [1, "already delivered"];
  let cancelled = false;
  t.mock.method(globalThis, "fetch", async (_url, { signal }) => {
    signal.addEventListener(
      "abort",
      () => {
        cancelled = true;
        finish.reject(new DOMException("stalled", "AbortError"));
      },
      { once: true },
    );
    await ready.promise;
    const r = new Response(gzipSync(JSON.stringify(payload)));
    const copy = r.arrayBuffer.bind(r);
    r.arrayBuffer = async () => {
      start.resolve();
      await finish.promise;
      return copy();
    };
    return r;
  });
  const life = new AbortController();
  const task = optionalPage("t1", "3507-1730", life.signal);
  return {
    ready,
    start,
    finish,
    life,
    task,
    payload,
    cancelled: () => cancelled,
  };
}

test("受信済みの坑口標高を描画待ちのあとに捨てない", async (t) => {
  const { ready, start, finish, task, payload, cancelled } = pending(t);
  // As seen on a software WebGL seek: fetch's response task runs
  // before an overdue timer, but arrayBuffer finishes in the next task.
  t.mock.timers.tick(4400);
  ready.resolve();
  await start.promise;
  t.mock.timers.tick(200);
  finish.resolve();
  assert.deepEqual(await task, payload);
  assert.equal(cancelled(), false);
});
test("応答の途中で止まった高さ資料も準備を塞ぎ続けない", async (t) => {
  const { ready, start, task, cancelled } = pending(t);
  ready.resolve();
  await start.promise;
  t.mock.timers.tick(8100);
  assert.equal(cancelled(), true);
  assert.equal(await task, undefined);
});
test("切替済みの区画の標高は取り込みを止める", async (t) => {
  const { ready, start, life, task, cancelled } = pending(t);
  ready.resolve();
  await start.promise;
  life.abort();
  assert.equal(cancelled(), true);
  assert.equal(await task, undefined);
});

test("長い経路で遠方の坑口標高だけを先読みし、区画照合時に一度だけ使う", async () => {
  const c = throughRoutes().find((row) => row.id === "coast-walk-rev");
  await inspectCourse(
    { ...c, metres: 0 },
    async ({ g, requests, length, update }) => {
      const tiles = () =>
        requests.filter((url) => url === "roads/t1/3507-1730.bin");
      assert.equal(tiles().length, 1);
      assert.equal(requests.includes("lanes/3507-1730.bin"), false);
      const at = Math.round(
        (12550 / length) * (g.attributes.position.count / 2 - 1),
      );
      assert.equal(g.userData.boreFit?.[at] ?? 0, 0);
      await update(12480 / length);
      assert.ok(requests.includes("lanes/3507-1730.bin"));
      assert.equal(g.userData.boreFit[at], 2);
      assert.ok(Math.abs(g.userData.deck(12480 / length) * 69 - 3.92) < 0.15);
      await update(0);
      await update(12550 / length);
      assert.equal(tiles().length, 1);
    },
  );
});

test("応答が早く届いても従来の4.5秒より前に本文を捨てない", async (t) => {
  const { ready, start, finish, task, payload, cancelled } = pending(t);
  t.mock.timers.tick(1800);
  ready.resolve();
  await start.promise;
  t.mock.timers.tick(2320);
  finish.resolve();
  assert.deepEqual(await task, payload);
  assert.equal(cancelled(), false);
});
