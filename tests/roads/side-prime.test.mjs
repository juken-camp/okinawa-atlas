import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { gzipSync } from "node:zlib";
import { BufferGeometry, Float32BufferAttribute } from "three";
import "../../scripts/roads/model.mjs";
import { assetsPending } from "../../drive/drive-assets.ts";
const { roadPages } = await import("../../drive/roads/pages.ts");

function point(id) {
  const [u, v] = id.split("-").map(Number);
  return [(u - 14016) * 32 + 16, (v - 6944) * 32 + 16];
}
const ids = [
  "14002-6954",
  "14003-6954",
  "14004-6954",
  "14004-6955",
  "14003-6955",
  "14002-6955",
  "14002-6956",
];
function route(walk, path = ids.slice(0, 2)) {
  const g = new BufferGeometry();
  const pos = path.flatMap((id) => {
    const [x, z] = point(id);
    return [x, 0, z, x, 0, z];
  });
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.userData.walk = walk;
  return g;
}
function fixture(t, receive = () => true) {
  const calls = [],
    jobs = [];
  let paints = 0;
  t.mock.method(globalThis, "fetch", async (url, { signal, priority }) => {
    if (!url.startsWith("./roads/s1/"))
      return new Response(null, { status: 404 });
    const id = url.split("/").at(-1).slice(0, -4);
    calls.push(id);
    if (!(await receive(id, signal, priority)))
      return new Response(null, { status: 404 });
    signal.throwIfAborted();
    const packet = [1, id, [[84, 4096, 4096, 142, 0]]];
    return new Response(gzipSync(JSON.stringify(packet)));
  });
  const pages = roadPages(
    () => paints++,
    (job) => jobs.push(job),
  );
  t.after(() => pages.dispose());
  const load = (i) => pages.around(...point(ids[i]), true).sides;
  const flush = async () => {
    await Promise.all(jobs.splice(0));
    await tick();
  };
  return { calls, pages, load, flush, count: () => paints };
}

test("長い徒歩だけ歩道を先読みし、非表示の着信や再訪で再描画しない", async (t) => {
  const { pages, calls, load, flush, count } = fixture(t);
  load(0);
  await flush();
  const before = count();
  pages.prime(route(false), 2250);
  pages.prime(route(true), 600);
  assert.deepEqual(calls, [ids[0]]);
  const g = route(true);
  pages.prime(g, 2250);
  pages.prime(g, 2250);
  assert.equal(assetsPending(), false);
  await flush();
  assert.equal(count(), before);
  assert.equal(load(1).length, 1);
  assert.equal(load(0).length, 1);
  assert.equal(load(1).length, 1);
  assert.deepEqual(calls, ids.slice(0, 2));
  await flush();
});

test("歩道の先読みは6枠を守り、実際に歩いた場所よりも未訪問を先に破棄する", async (t) => {
  const { pages, calls, load, flush } = fixture(t);
  load(0);
  await flush();
  pages.prime(route(true, ids), 14000);
  await flush();
  assert.deepEqual(calls, ids.slice(0, 6));
  load(6);
  await flush();
  assert.equal(load(0).length, 1);
  assert.deepEqual(calls, ids);
});

test("歩道の先読み失敗は初訪時に再試行し、成功後は再取得しない", async (t) => {
  let trial = 0;
  const { pages, calls, load, flush } = fixture(
    t,
    (id) => id !== ids[1] || ++trial > 1,
  );
  pages.prime(route(true), 2250);
  await flush();
  assert.equal(load(1).length, 0);
  await flush();
  assert.equal(load(1).length, 1);
  assert.deepEqual(calls, [ids[0], ids[1], ids[1]]);
});

test("使用前の歩道が到着する前にシーンを閉じたら要求を取り消す", async (t) => {
  const gate = Promise.withResolvers(),
    signals = [];
  const { pages, flush, count } = fixture(t, (_id, signal) => {
    signals.push(signal);
    return gate.promise;
  });
  pages.prime(route(true), 2250);
  assert.equal(signals.length, 2);
  pages.dispose();
  gate.resolve(true);
  await flush();
  assert.ok(signals.every((signal) => signal.aborted));
  assert.equal(count(), 0);
});

for (const back of [false, true]) {
  test(
    "先読み中の移動で、着信時の区画だけ更新 " + (back ? "再訪" : "離脱"),
    async (t) => {
      const gate = Promise.withResolvers();
      const { pages, load, flush, count } = fixture(
        t,
        (id) => id === ids[1] && gate.promise,
      );
      pages.prime(route(true, [ids[1], ids[1]]), 2250);
      load(1);
      load(0);
      if (back) load(1);
      gate.resolve(true);
      await flush();
      assert.equal(count(), Number(back));
      assert.equal(load(1).length, 1);
    },
  );
}
test("節約設定と低速通信では現在の歩道だけを取得する", async (t) => {
  for (const info of [
    { saveData: true },
    { effectiveType: "slow-2g" },
    { effectiveType: "2g" },
    { effectiveType: "4g" },
    undefined,
  ]) {
    await t.test(JSON.stringify(info) ?? "未提供", async (s) => {
      const saved = Object.getOwnPropertyDescriptor(navigator, "connection");
      Object.defineProperty(navigator, "connection", {
        configurable: true,
        value: info,
      });
      s.after(() => {
        if (saved) Object.defineProperty(navigator, "connection", saved);
        else delete navigator.connection;
      });
      const priorities = [];
      const { pages, load, calls, flush } = fixture(
        s,
        (_id, _signal, priority) => {
          priorities.push(priority);
          return true;
        },
      );
      load(0);
      await flush();
      pages.prime(route(true), 2250);
      await flush();
      const future = !info || info.effectiveType === "4g";
      assert.deepEqual(calls, ids.slice(0, future ? 2 : 1));
      load(1);
      await flush();
      assert.equal(load(1).length, 1);
      assert.deepEqual(priorities, ["auto", future ? "low" : "auto"]);
    });
  }
});
