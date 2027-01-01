import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { readFileSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import { BufferGeometry, Float32BufferAttribute } from "three";
import "../../scripts/roads/model.mjs";
import { assetsPending } from "../../drive/drive-assets.ts";
const { roadPages } = await import("../../drive/roads/pages.ts");

// A completed 831-byte t1 transfer was logged 2,213 ms after the request.
// WebKit handled the 4.5 s timer at +8,967 ms and the grace timer at
// +11,449 ms. The response callback arrived at +22,280 ms, just before
// the matching lane response at +22,296 ms.
const delivered = { startTime: 3042, responseEnd: 5254, encodedBodySize: 831 };
function setup(
  t,
  {
    bridge,
    warm,
    entry = bridge ? { ...delivered, encodedBodySize: 469 } : delivered,
    corrupt,
  } = {},
) {
  const id = bridge ? "3504-1732" : "3501-1738";
  const type = bridge ? "b2" : "t1";
  const [x, z] = bridge ? [72, -419] : [-348, 315];
  const profile = "./roads/" + type + "/" + id + ".bin";
  const lane = "./lanes/" + id + ".bin";
  const baseURI = "https://example.test/atlas/drive.html";
  const saved = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { baseURI },
  });
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, "document", saved);
    else delete globalThis.document;
  });
  // The log captures responseEnd. Mock the matching request start at +1 ms.
  let now = 3041;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(performance, "now", () => now);
  t.mock.method(performance, "getEntriesByName", (url, kind) =>
    kind === "resource" && url === new URL(profile, baseURI).href && entry
      ? [entry]
      : [],
  );
  const lanes = Promise.withResolvers(),
    packet = Promise.withResolvers();
  let changed = 0,
    requests = 0,
    stopped = 0,
    decoded = 0;
  const json = Response.prototype.json;
  t.mock.method(Response.prototype, "json", async function () {
    const value = await json.call(this);
    decoded++;
    return value;
  });
  t.mock.method(globalThis, "fetch", async (url, { signal }) => {
    if (url !== lane && url !== profile)
      return new Response(null, { status: 404 });
    const gate = url === lane ? lanes : packet;
    if (url === profile) requests++;
    const cancel = () => {
      if (url === profile) stopped++;
      gate.resolve();
    };
    signal.addEventListener("abort", cancel, { once: true });
    await gate.promise;
    signal.removeEventListener("abort", cancel);
    signal.throwIfAborted();
    const bytes = readFileSync("public/" + url.slice(2));
    if (corrupt && url === profile) {
      const data = JSON.parse(gunzipSync(bytes));
      data[1] = "0".repeat(64);
      return new Response(gzipSync(JSON.stringify(data)));
    }
    return new Response(bytes);
  });
  const pages = roadPages(() => changed++);
  const read = () => pages.around(x, z, false);
  t.after(() => {
    pages.dispose();
    lanes.resolve();
    packet.resolve();
  });
  if (warm) {
    const g = new BufferGeometry();
    const points = Array.from({ length: 4 }, () => [x, 0, z]).flat();
    g.setAttribute("position", new Float32BufferAttribute(points, 3));
    pages.prime(g, 1190);
    g.dispose();
    assert.equal(requests, 1);
  }
  read();
  assert.equal(requests, 1);
  return {
    pages,
    lanes,
    packet,
    read,
    stats: () => ({ changed, requests, stopped, decoded }),
    advance(ms) {
      now += ms;
      t.mock.timers.tick(ms);
    },
  };
}
async function until(fn) {
  const deadline = Date.now() + 20000;
  while (!fn() && Date.now() < deadline) await tick();
  assert.ok(fn());
}

for (const [bridge, warm, corrupt] of [
  [false, false, false],
  [false, true, false],
  [true, false, false],
  [true, false, true],
]) {
  const name = [
    bridge ? "橋" : "坑口",
    warm ? "先読み" : "通常",
    corrupt ? "不一致" : "一致",
  ];
  test(
    "期限内に転送済みで道路に先着した断面の照合 " + name.join(" "),
    async (t) => {
      const p = setup(t, { bridge, warm, corrupt });
      p.advance(8967);
      p.advance(2482);
      assert.equal(p.stats().stopped, 0);
      p.advance(10831);
      p.packet.resolve();
      await until(() => p.stats().decoded === 1);
      p.advance(16);
      p.lanes.resolve();
      await until(() => p.stats().changed > 0 && !assetsPending());
      const r = p.read();
      const count = bridge
        ? r.spans.filter((s) => s.way === 64181932).length
        : r.bores.length;
      assert.equal(count, corrupt ? 0 : bridge ? 1 : 9);
      assert.equal(p.stats().requests, 1);
      assert.equal(p.stats().stopped, 0);
    },
  );
}
for (const laneFirst of [true, false])
  test("断面の期限後に初回待ちも追加の更新もしない " + laneFirst, async (t) => {
    const p = setup(t, { bridge: true });
    if (laneFirst) {
      p.lanes.resolve();
      await until(() => p.stats().changed > 0);
      assert.equal(assetsPending(), true);
    }
    p.advance(8967);
    p.advance(2482);
    assert.equal(p.stats().stopped, laneFirst ? 1 : 0);
    if (!laneFirst) p.lanes.resolve();
    await until(() => p.stats().changed > 0 && !assetsPending());
    const before = p.stats().changed;
    p.advance(10831);
    p.packet.resolve();
    if (!laneFirst) await until(() => p.stats().decoded > 0);
    await tick();
    assert.equal(p.read().spans.length, 0);
    assert.equal(p.stats().changed, before);
    assert.equal(p.stats().requests, 1);
  });
for (const [reason, entry] of [
  ["未受信", null],
  ["前の取得", { ...delivered, startTime: 3040 }],
  ["空", { ...delivered, encodedBodySize: 0 }],
  ["受信中", { ...delivered, responseEnd: 0 }],
  ["期限超過", { ...delivered, responseEnd: 7542 }],
  ["サイズ超過", { ...delivered, encodedBodySize: 16385 }],
])
  test("背景の待ちに移行しない " + reason, async (t) => {
    const p = setup(t, { entry });
    p.advance(8967);
    p.advance(341);
    if (reason === "サイズ超過") p.advance(1800);
    assert.equal(p.stats().stopped, 1);
  });
for (const dispose of [false, true])
  test("転送後の待機も破棄と上限を守る " + dispose, async (t) => {
    const p = setup(t);
    p.advance(8967);
    p.advance(2482);
    assert.equal(p.stats().stopped, 0);
    if (dispose) p.pages.dispose();
    else p.advance(15000);
    assert.equal(p.stats().stopped, 1);
    await tick();
    assert.equal(p.stats().changed, 0);
  });
