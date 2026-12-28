import { test } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import {
  setImmediate as tick,
  setInterval as interval,
} from "node:timers/promises";
import { segment } from "../../scripts/roads/model.mjs";
import { assetsPending } from "../../drive/drive-assets.ts";
const { roadPages } = await import("../../drive/roads/pages.ts");

const id = "3504-1736";
const regular = JSON.stringify([segment(6, -45, 0, 45, 0, 64)]);
const response = (v) =>
  new Response(gzipSync(typeof v === "string" ? v : JSON.stringify(v)));
const attrs = [
  2,
  createHash("sha256").update(regular).digest("hex"),
  1,
  [[0, 2, 1, 69]],
  [],
  [],
  [],
];
const paths = [1, id, [[16200, 16384, 500, 0, 1]]];
const sides = [1, "14017-6946", [[84, 8000, 18, 321, 0]]];
const requests = [
  "./roads/s1/14017-6946.bin",
  "./roads/v2/3504-1736.bin",
  "./roads/w1/3504-1736.bin",
];

function offer(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const delayed = Promise.withResolvers(),
    abort = [];
  t.mock.method(globalThis, "fetch", async (name, options) => {
    if (name.startsWith("./lanes/")) return response(regular);
    const { signal } = options;
    signal.addEventListener("abort", () => abort.push(name));
    await delayed.promise;
    signal.throwIfAborted();
    return response(
      name.includes("/w1/") ? paths : name.includes("/s1/") ? sides : attrs,
    );
  });
  let touched = 0;
  const pages = roadPages(() => {
    touched++;
  });
  t.after(() => {
    pages.dispose();
    delayed.resolve();
  });
  const read = () => pages.around(64, 64, true);
  return { read, pages, delayed, abort, count: () => touched };
}
async function ready(fn) {
  // The application's setTimeout clock is frozen. The gzip reader is a
  // real libuv job, so counting event-loop turns races the worker pool,
  // especially when no road lookup takes place in the predicate.
  if (fn()) return;
  const deadline = performance.now() + 4000;
  for await (const _ of interval(2)) {
    if (fn()) return;
    if (performance.now() >= deadline) break;
  }
  assert.ok(fn(), "readiness predicate");
}

test("補足が遅くても元の道路は先に有効になり、2.8秒後の属性と歩道を取り込む", async (t) => {
  const { read, delayed, abort, count } = offer(t);
  assert.equal(read().near.size, 0);
  await ready(() => read().near.size > 0);
  t.mock.timers.tick(450);
  await tick();
  assert.equal(assetsPending(), false);
  const [a] = read().near;
  assert.equal(a[6], undefined);
  assert.equal(read().foot.size, 0);
  assert.equal(read().sides.length, 0);
  t.mock.timers.tick(2350);
  assert.deepEqual(abort, []);
  const n = count();
  delayed.resolve();
  await ready(() => read().foot.size && read().sides.length && a[6]?.dm);
  assert.equal(read().sides.length, 1);
  assert.equal(a[6].dm, 69);
  assert.equal(read().near.size, 1);
  assert.ok(count() > n);
});
test("破棄済みの区画で補足の通信を打ち切り、遅い応答は再描画しない", async (t) => {
  const { read, delayed, abort, count, pages } = offer(t);
  read();
  pages.dispose();
  const n = count();
  delayed.resolve();
  for (let i = 0; i < 10; i++) await tick();
  assert.deepEqual(abort.sort(), requests);
  assert.equal(count(), n);
  assert.equal(assetsPending(), false);
});
test("応答のない区画も一定時間で解放する", async (t) => {
  const { read, delayed, abort } = offer(t);
  read();
  await ready(() => read().near.size > 0);
  t.mock.timers.tick(21000);
  delayed.resolve();
  await ready(() => !assetsPending());
  assert.deepEqual(abort.sort(), requests);
  assert.equal(read().near.size, 1);
  assert.equal(read().foot.size, 0);
  assert.equal(read().sides.length, 0);
});

import { readFileSync } from "node:fs";
function island(t) {
  const lanes = Promise.withResolvers(),
    bridge = Promise.withResolvers();
  const start = [],
    cancel = [];
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(globalThis, "fetch", async (url, { signal }) => {
    const bridgeFile = url.includes("/b2/");
    if (!bridgeFile && !url.startsWith("./lanes/"))
      return new Response(null, { status: 404 });
    const key = bridgeFile ? "span" : "road";
    start.push(key);
    const delayed = bridgeFile ? bridge : lanes;
    const stop = () => {
      cancel.push(key);
      delayed.reject(new DOMException("abort", "AbortError"));
    };
    signal.addEventListener("abort", stop);
    try {
      await delayed.promise;
    } finally {
      signal.removeEventListener("abort", stop);
    }
    signal.throwIfAborted();
    return new Response(readFileSync("public/" + url.slice(2)));
  });
  const pages = roadPages(() => {});
  const read = () => pages.around(72, -419, false);
  t.after(() => {
    pages.dispose();
    lanes.resolve();
    bridge.resolve();
  });
  return { lanes, bridge, start, cancel, read, pages };
}
test("古宇利の断面を街路の展開と並行取得する。2秒遅れても一度だけ適用する", async (t) => {
  const { lanes, bridge, start, cancel, read } = island(t);
  read();
  const concurrent = start.slice();
  lanes.resolve();
  await ready(() => read().near.size > 0);
  assert.equal(read().spans.length, 0);
  t.mock.timers.tick(2050);
  bridge.resolve();
  await ready(() => !assetsPending());
  assert.deepEqual(cancel, []);
  assert.deepEqual(concurrent.sort(), ["road", "span"]);
  assert.equal(read().spans.filter((s) => s.way === 64181932).length, 1);
  assert.equal(start.length, 2);
});
test("古宇利の未応答の断面は初回表示を待たせ続けず、基点の橋を失わない", async (t) => {
  const { lanes, start, cancel, read } = island(t);
  read();
  lanes.resolve();
  await ready(() => read().near.size > 0);
  t.mock.timers.tick(6200);
  await ready(() => !assetsPending());
  assert.deepEqual(cancel, ["span"]);
  assert.ok([...read().near].some((e) => e[5] & 1));
  assert.equal(read().spans.length, 0);
  assert.equal(start.length, 2);
});
test("遅れた橋のデータは破棄したシーンを更新しない", async (t) => {
  const { lanes, bridge, cancel, read, pages } = island(t);
  read();
  lanes.resolve();
  await ready(() => read().near.size > 0);
  pages.dispose();
  bridge.resolve();
  await ready(() => !assetsPending());
  assert.deepEqual(cancel, ["span"]);
});
test("8 km区画の反対側では要求を見送り、橋に近づくと元の対応表を使う", async (t) => {
  const { lanes, bridge, start, read, pages } = island(t);
  pages.around(100, -443, false);
  lanes.resolve();
  await ready(() => !assetsPending());
  assert.deepEqual(start, ["road"]);
  assert.ok(read().near.size > 0);
  assert.deepEqual(start, ["road", "span"]);
  bridge.resolve();
  await ready(() => !assetsPending());
  const data = read();
  assert.ok(data.spans.some((s) => s.way === 64181932));
  assert.ok([...data.near].some((e) => e[7]?.span?.way === 64181932));
  pages.around(100, -443, false);
  read();
  assert.deepEqual(start, ["road", "span"]);
});
