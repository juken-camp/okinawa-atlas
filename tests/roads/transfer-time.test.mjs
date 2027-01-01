import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setImmediate as tick } from "node:timers/promises";
import { optionalPage } from "../../drive/roads/supplement.ts";
import { corridor } from "../../drive/roads/corridor.ts";
import files from "../../drive/roads/tiles.json" with { type: "json" };

// Replay the order observed with WebKit under load. A local tile has
// finished, but a long frame lets the older timer run before the JS fetch
// callback. The additional wait must be tied to this trip's transfer.
function delayed(t, route, elapsed, entry) {
  const old = Object.getOwnPropertyDescriptor(globalThis, "document");
  const baseURI = "https://example.test/atlas/drive.html";
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { baseURI },
  });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, "document", old);
    else delete globalThis.document;
  });
  let now = 5000;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(performance, "now", () => now);
  t.mock.method(performance, "getEntriesByName", (url, kind) => {
    assert.equal(kind, "resource");
    return url === new URL(route, baseURI).href && entry ? [entry] : [];
  });
  const response = Promise.withResolvers();
  let requested;
  t.mock.method(globalThis, "fetch", async (path, { signal }) => {
    assert.equal(path, route);
    requested = signal;
    signal.addEventListener(
      "abort",
      () => response.reject(new DOMException("abort", "AbortError")),
      { once: true },
    );
    return response.promise;
  });
  return {
    run(ms) {
      now = 5000 + elapsed;
      t.mock.timers.tick(ms);
    },
    deliver() {
      response.resolve(new Response(readFileSync("public/" + route.slice(2))));
    },
    stopped() {
      return requested.aborted;
    },
  };
}
const valid = { startTime: 5150, responseEnd: 6270, encodedBodySize: 469 };
const id = "3504-1732",
  path = "./roads/b2/" + id + ".bin";
for (const elapsed of [7280, 25320])
  test(
    "受信済みの橋の断面を期限通知が先行しても一度だけ展開 " + elapsed,
    async (t) => {
      const p = delayed(t, path, elapsed, valid);
      const waiting = optionalPage("b2", id, new AbortController().signal);
      p.run(4500);
      p.run(900);
      assert.equal(p.stopped(), false);
      p.deliver();
      const rows = await waiting;
      assert.equal(rows?.[0], 2);
      assert.ok(rows[3].some((v) => v.way === 64181932));
    },
  );

test("前回取得・未完了・空・本当に遅い応答の断面を現在の取得完了とは見なさない", async (t) => {
  for (const entry of [
    undefined,
    { ...valid, startTime: 4999 },
    { ...valid, responseEnd: 0 },
    { ...valid, encodedBodySize: 0 },
    { ...valid, responseEnd: 9590 },
  ]) {
    await t.test(JSON.stringify(entry) ?? "未取得", async (s) => {
      const p = delayed(s, path, 7500, entry);
      const waiting = optionalPage("b2", id, new AbortController().signal);
      p.run(4500);
      p.run(341);
      assert.equal(await waiting, undefined);
      assert.equal(p.stopped(), true);
    });
  }
});
for (const dispose of [false, true])
  test("取得済みでも廃棄と通知待ちの上限を守る " + dispose, async (t) => {
    const p = delayed(t, path, 25320, valid);
    const life = new AbortController();
    const waiting = optionalPage("b2", id, life.signal);
    p.run(4500);
    p.run(341);
    assert.ok(!p.stopped());
    if (dispose) life.abort();
    else p.run(1800);
    assert.equal(await waiting, undefined);
    assert.ok(p.stopped());
  });
for (const [elapsed, first, retry] of [
  [25320, 15000, 900],
  [4027, 2700, 2025],
  [9000, 2700, 0],
  [7010, 2700, 850],
])
  test(
    "地形の受信を待つ場合も長期中断の境界を越えない " + elapsed,
    async (t) => {
      const id = files.h1[0],
        [u, v] = id.split("-").map(Number);
      const g = {
        attributes: {
          position: {
            count: 2,
            getX: () => 64 * (u - 7008) + 30,
            getZ: () => 64 * (v - 3472) + 30,
          },
        },
      };
      const p = delayed(t, "./roads/h1/" + id + ".bin", elapsed, valid);
      let calls = 0;
      const done = Promise.withResolvers();
      const task = corridor(
        "h1",
        5,
        () => calls++,
        () => true,
        (_k, data) => data,
        () => {},
        (_g, _l, rows) => done.resolve(rows),
      );
      t.after(task.dispose);
      task.update(g, 500);
      p.run(first);
      p.run(retry);
      const suspended = elapsed >= 9000;
      assert.equal(p.stopped(), suspended);
      p.deliver();
      const rows = await done.promise;
      if (suspended) assert.equal(rows, undefined);
      else assert.equal(rows.get(id)[0], 1);
      await tick();
      assert.equal(calls, 1);
    },
  );

for (const [type, side, label] of [
  ["s1", "14003-6954", "歩道"],
  ["p1", "3500-1738", "街灯"],
]) {
  const pavement = "./roads/" + type + "/" + side + ".bin";
  test(
    "期限内に受信した" + label + "だけ遅れた通知後も利用できる",
    async (t) => {
      const p = delayed(t, pavement, 33962, valid);
      const waiting = optionalPage(type, side, new AbortController().signal);
      p.run(15000);
      p.run(1799);
      assert.equal(p.stopped(), false);
      p.deliver();
      const rows = await waiting;
      assert.equal(rows?.[1], side);
      assert.ok(rows[2].length);
    },
  );

  test(
    "未完了か古い" + label + "の読み込みは15秒の期限で直ちに打ち切る",
    async (t) => {
      for (const entry of [
        undefined,
        { ...valid, startTime: 4999 },
        { ...valid, responseEnd: 0 },
        { ...valid, responseEnd: 5149 },
        { ...valid, encodedBodySize: 0 },
        { ...valid, responseEnd: 20001 },
      ]) {
        await t.test(JSON.stringify(entry) ?? "未取得", async (s) => {
          const p = delayed(s, pavement, 33962, entry);
          const waiting = optionalPage(
            type,
            side,
            new AbortController().signal,
          );
          p.run(14999);
          assert.equal(p.stopped(), false);
          p.run(1);
          assert.equal(p.stopped(), true);
          assert.equal(await waiting, undefined);
        });
      }
    },
  );

  for (const dispose of [false, true])
    test(
      "受信済みの" + label + "にも破棄と復号の上限がある " + dispose,
      async (t) => {
        const p = delayed(t, pavement, 33962, valid);
        const life = new AbortController();
        const waiting = optionalPage(type, side, life.signal);
        p.run(15000);
        assert.equal(p.stopped(), false);
        if (dispose) life.abort();
        else p.run(1800);
        assert.equal(p.stopped(), true);
        assert.equal(await waiting, undefined);
      },
    );
}
