import { test } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { setImmediate as tick } from "node:timers/promises";
import { segment } from "../../scripts/roads/model.mjs";
import { assetsPending } from "../../drive/drive-assets.ts";
const { roadPages } = await import("../../drive/roads/pages.ts");

const id = "3504-1736";
const regular = JSON.stringify([segment(6, -45, 0, 45, 0, 64)]);
const response = (v) =>
  new Response(gzipSync(typeof v === "string" ? v : JSON.stringify(v)));
const attrs = [
  1,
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
  "./roads/v1/3504-1736.bin",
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
  for (let i = 0; i < 2000; i++) {
    if (fn()) return;
    await tick();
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
