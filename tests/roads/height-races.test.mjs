import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { streetHeight, reliefPlan } from "../../drive/roads/shared-height.ts";
import { earthworkFor } from "../../drive/roads/earthwork-field.ts";

const path = [
  { x: -401.1, z: 349 },
  { x: -377.3, z: 349 },
];
const base = () => 15 / 69;
const tile = (url) => readFileSync("public/" + url.replace(/^\.\//, ""));
const complete = (url) => new Response(tile(url));
const drain = () => new Promise((resolve) => setImmediate(resolve));
function deadline(t) {
  let elapsed = 0;
  t.mock.method(performance, "now", () => elapsed);
  // Only the visit timer is virtual. Keep the stream reader and
  // per-page network timers on their own clocks.
  const set = globalThis.setTimeout,
    unset = globalThis.clearTimeout;
  const pending = new Map();
  t.mock.method(globalThis, "setTimeout", (run, ms, ...args) => {
    if (ms !== 650) return set(run, ms, ...args);
    const id = {};
    pending.set(id, { at: elapsed + ms, run });
    return id;
  });
  t.mock.method(globalThis, "clearTimeout", (id) => {
    if (!pending.delete(id)) unset(id);
  });
  return (ms) => {
    elapsed += ms;
    for (const [id, timer] of pending)
      if (timer.at <= elapsed) {
        pending.delete(id);
        timer.run();
      }
  };
}
test("応答ヘッダだけ届いた h1 の本文も、地形の期限で中断する", async (t) => {
  const advance = deadline(t);
  const streams = [];
  t.mock.method(globalThis, "fetch", async (url, { signal }) => {
    const data = tile(url);
    return new Response(
      new ReadableStream({
        start(queue) {
          streams.push(signal);
          queue.enqueue(data.subarray(0, 2));
          signal.addEventListener("abort", () => queue.error(signal.reason), {
            once: true,
          });
        },
      }),
    );
  });
  let settled = false;
  const pending = streetHeight(base, 0, path).then((h) => {
    settled = true;
    return h;
  });
  await drain();
  assert.equal(streams.length, reliefPlan(0, path).ids.length);
  advance(649);
  await drain();
  assert.equal(settled, false);
  assert(streams.every((s) => !s.aborted));
  advance(1);
  assert.equal(await pending, base);
  assert(streams.every((s) => s.aborted));
  await drain();
});
test("別の訪問で同じ h1 区画が先に届いても、遅い方の期限と標高を分離する", async (t) => {
  const advance = deadline(t);
  const queued = [];
  let slow = true;
  t.mock.method(globalThis, "fetch", (url, { signal }) =>
    slow
      ? new Promise((done) => queued.push({ url, signal, done }))
      : Promise.resolve(complete(url)),
  );
  const early = streetHeight(base, 0, path);
  assert(queued.length >= 2);
  advance(480);
  slow = false;
  const other = () => 8 / 69;
  const ready = await streetHeight(other, 0, path);
  assert.notEqual(ready, other);
  const sample = () =>
    Array.from({ length: 45 }, (_, i) => ready(-400 + i * 0.5, 349));
  const first = sample();
  assert(first.some((h) => h !== other()));
  advance(170);
  assert.equal(await early, base);
  assert(queued.every((q) => q.signal.aborted));
  for (const q of queued) q.done(complete(q.url));
  await drain();
  assert.deepEqual(sample(), first);
  assert.equal(ready(-387, 365), other());
});
test("h1 の待機中に別の訪問の f1 が完了しても地形を取り違えない", async (t) => {
  const advance = deadline(t);
  const waiting = [];
  t.mock.method(globalThis, "fetch", (url, { signal }) =>
    url.includes("/h1/")
      ? new Promise((done, reject) => {
          waiting.push(signal);
          signal.addEventListener("abort", () => reject(signal.reason), {
            once: true,
          });
        })
      : Promise.resolve(complete(url)),
  );
  const early = streetHeight(base, 0, path);
  advance(150);
  const other = await streetHeight(base, 0, [
    { x: -80, z: 160 },
    { x: -70, z: 160 },
  ]);
  assert(earthworkFor(other)?.profiles.has("3503-1737"));
  advance(500);
  assert.equal(await early, base);
  assert(waiting.length && waiting.every((s) => s.aborted));
  assert(earthworkFor(other)?.profiles.has("3503-1737"));
});
