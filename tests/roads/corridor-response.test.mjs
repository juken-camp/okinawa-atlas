import { test } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { setImmediate as turn } from "node:timers/promises";
import { corridor } from "../../drive/roads/corridor.ts";
import files from "../../drive/roads/tiles.json" with { type: "json" };

function request(t, type, second) {
  const id = files[type][0];
  const other = files[type][1];
  const positions = [id, other].map((key) => key.split("-").map(Number));
  const tile = (i) => positions[i >= 32 ? 1 : 0];
  const g = {
    attributes: {
      position: {
        count: second ? 34 : 2,
        getX: (i) => 64 * (tile(i)[0] - 7008) + 32,
        getZ: (i) => 64 * (tile(i)[1] - 3472) + 32,
      },
    },
  };
  const reply = Promise.withResolvers();
  const done = Promise.withResolvers();
  let signal,
    elapsed = 0,
    refresh = 0;
  const result = [];
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(performance, "now", () => elapsed);
  t.mock.method(globalThis, "fetch", (url, options) => {
    if (second === "missing" && url.endsWith("/" + other + ".bin"))
      return new Promise((_, reject) =>
        options.signal.addEventListener(
          "abort",
          () => reject(options.signal.reason),
          { once: true },
        ),
      );
    assert.equal(url, "./roads/" + type + "/" + id + ".bin");
    signal = options.signal;
    return reply.promise;
  });
  const plan = corridor(
    type,
    5,
    () => {
      refresh++;
      done.resolve();
    },
    () => true,
    (key, payload) => (payload?.[1] === key ? payload[2] : undefined),
    (_g, n) => assert.equal(n, second ? 2 : 1),
    (_g, _l, data) => result.push(data?.get(id) ?? "local"),
    second === "prepared" ? new Map([[other, 9]]) : undefined,
  );
  plan.update(g, 500);
  return {
    plan,
    result,
    done: done.promise,
    count: () => refresh,
    aborted: () => signal.aborted,
    deliver() {
      reply.resolve(new Response(gzipSync(JSON.stringify([1, id, 7]))));
    },
    tick(ms) {
      elapsed += ms;
      t.mock.timers.tick(ms);
    },
  };
}

for (const type of ["a1", "h1"]) {
  test(type + " 受信済みの区画を長い描画の直後に取り消さない", async (t) => {
    const r = request(t, type);
    // At 4.185 s WebKit delivered the expired initial timer, then a
    // completed response 0–2 ms later in a different task.
    r.tick(4185);
    assert.equal(r.aborted(), false);
    r.tick(2);
    r.deliver();
    await r.done;
    assert.deepEqual(r.result, [7]);
    r.tick(5000);
    assert.equal(r.count(), 1);
    r.plan.dispose();
  });
}
test("長い処理でも応答の猶予は一度のみ", async (t) => {
  const r = request(t, "h1");
  r.tick(3610);
  assert.equal(r.aborted(), false);
  r.tick(341);
  assert.equal(r.aborted(), true);
  r.deliver();
  await turn();
  assert.deepEqual(r.result, ["local"]);
  assert.equal(r.count(), 1);
  r.plan.dispose();
});
test("期限どおりなら欠測を待たない", async (t) => {
  const r = request(t, "a1");
  r.tick(2700);
  assert.equal(r.aborted(), true);
  assert.deepEqual(r.result, ["local"]);
  r.deliver();
  await turn();
  assert.equal(r.count(), 1);
  r.plan.dispose();
});
test("区間を離れたら応答猶予中でも処理を終了する", async (t) => {
  const r = request(t, "h1");
  r.tick(4010);
  assert.equal(r.aborted(), false);
  r.plan.dispose();
  assert.equal(r.aborted(), true);
  r.deliver();
  await turn();
  r.tick(9000);
  assert.deepEqual(r.result, []);
  assert.equal(r.count(), 0);
});

function timing(t, type, overrides = {}) {
  // Use an isolated URL, with a page of the same name in a previous leg.
  const baseURI = "https://example.test/atlas/drive.html";
  const path = new URL(
    "./roads/" + type + "/" + files[type][0] + ".bin",
    baseURI,
  );
  const original = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { baseURI },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "document", original);
    else delete globalThis.document;
  });
  t.mock.method(performance, "getEntriesByName", (name, kind) =>
    name === path.href && kind === "resource"
      ? [
          {
            startTime: 580,
            responseEnd: 581,
            encodedBodySize: 10512,
            ...overrides,
          },
        ]
      : [],
  );
}
for (const elapsed of [2700, 2797, 4185]) {
  test(
    "h1 ダウンロード完了後に応答処理を待てる " + elapsed + "ms",
    async (t) => {
      timing(t, "h1");
      const r = request(t, "h1");
      r.tick(elapsed);
      r.tick(500);
      assert.equal(r.aborted(), false);
      r.deliver();
      await r.done;
      assert.deepEqual(r.result, [7]);
      r.plan.dispose();
    },
  );
}
for (const [name, override] of [
  ["別経路", { startTime: -1000 }],
  ["空", { encodedBodySize: 0 }],
  ["途中", { responseEnd: 0 }],
]) {
  test("a1 未着を延長しない " + name, async (t) => {
    timing(t, "a1", override);
    const r = request(t, "a1");
    r.tick(2700);
    assert.equal(r.aborted(), true);
    r.deliver();
    await turn();
    assert.deepEqual(r.result, ["local"]);
    r.plan.dispose();
  });
}
test("転送済みでも解凍を無期限に待たない", async (t) => {
  timing(t, "h1");
  const r = request(t, "h1");
  r.tick(2797);
  assert.equal(r.aborted(), false);
  r.tick(1801);
  assert.equal(r.aborted(), true);
  r.deliver();
  await turn();
  assert.deepEqual(r.result, ["local"]);
  r.plan.dispose();
});

// Two required pages, only the first with a current transfer record.
for (const cached of [false, true]) {
  test(
    cached
      ? "復元済みの2枚目は転送記録を要求しない"
      : "1枚の転送記録では残りの未着を延長しない",
    async (t) => {
      timing(t, "h1");
      const r = request(t, "h1", cached ? "prepared" : "missing");
      r.tick(2700);
      assert.equal(r.aborted(), !cached);
      r.deliver();
      await r.done;
      await turn();
      assert.deepEqual(r.result, [cached ? 7 : "local"]);
      assert.equal(r.count(), 1);
      r.plan.dispose();
    },
  );
}
test("転送記録が残っても長い中断からの復帰で猶予を再開しない", async (t) => {
  timing(t, "a1");
  const r = request(t, "a1");
  r.tick(9100);
  assert.equal(r.aborted(), true);
  r.deliver();
  await turn();
  assert.deepEqual(r.result, ["local"]);
  assert.equal(r.count(), 1);
  r.plan.dispose();
});
