import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import {
  streetHeight,
  withRelief,
  reliefPlan,
} from "../../drive/roads/shared-height.ts";
import { earthworkFor } from "../../drive/roads/earthwork-field.ts";

const route = [
  { x: -401.1, z: 349 },
  { x: -377.3, z: 349 },
];
const base = () => 15 / 69;
const makeResponse = (url) =>
  new Response(readFileSync("public/" + url.replace(/^\.\//, "")));
test("地形を選べない島・短距離・不正座標では取得しない", async (t) => {
  const mock = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(null, { status: 404 }),
  );
  for (const [area, path] of [
    [1, route],
    [0, []],
    [0, [route[0]]],
    [0, [route[0], { ...route[0], x: -402 }]],
    [0, [route[0], { x: Number.NaN, z: 350 }]],
    [0, [route[0], { x: Infinity, z: 350 }]],
    [
      0,
      [
        { x: -80, z: 160 },
        { x: Infinity, z: 160 },
      ],
    ],
  ])
    assert.equal(await streetHeight(base, area, path), base);
  assert.equal(mock.mock.callCount(), 0);
});

test("h1 の読込は全区画が揃った場合に限り、経路の端でも同じ内容を使う", async (t) => {
  const requested = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    requested.push(url);
    return makeResponse(url);
  });
  const info = reliefPlan(0, route);
  assert.ok(info?.ids.length >= 2);
  const out = await streetHeight(base, 0, route, 5000);
  assert.notEqual(out, base);
  assert.deepEqual(
    requested.sort(),
    info.ids.map((id) => "./roads/h1/" + id + ".bin"),
  );
  const reverse = await streetHeight(base, 0, route.slice().reverse(), 5000);
  assert.notEqual(reverse, base);
  const y = [];
  for (let i = 0; i < 60; i++) {
    const x = -401.1 + i * 0.4;
    const a = out(x, 349);
    assert.ok(a > 0 && Number.isFinite(a));
    assert.equal(a, reverse(x, 349));
    y.push(a);
  }
  assert.ok(y.some((h) => h !== base()));
  assert.equal(out(-387, 365), base());
  assert.equal(earthworkFor(out), undefined);
});

test("h1 の一部欠落・破損・遅着時は島の高さを途中で切り替えない", async (t) => {
  const bad = reliefPlan(0, route).ids.at(-1);
  const mock = t.mock.method(globalThis, "fetch", async (url) =>
    url.includes(bad) ? new Response(null, { status: 404 }) : makeResponse(url),
  );
  assert.equal(await streetHeight(base, 0, route, 5000), base);
  for (const row of [
    [1, bad, [1, 6500], [], []],
    [1, "7000-3477", [1, 100], [], []],
  ]) {
    mock.mock.mockImplementation(async (url) =>
      url.includes(bad)
        ? new Response(gzipSync(JSON.stringify(row)))
        : makeResponse(url),
    );
    assert.equal(await streetHeight(base, 0, route, 5000), base);
  }
  let send, signal;
  mock.mock.mockImplementation(async (url, opts) =>
    url.includes(bad)
      ? new Promise((resolve) => {
          send = resolve;
          signal = opts.signal;
        })
      : makeResponse(url),
  );
  const fallback = await streetHeight(base, 0, route, 15);
  assert.equal(fallback, base);
  assert.ok(signal.aborted);
  send(makeResponse("./roads/h1/" + bad + ".bin"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(fallback(-380, 349), base());
});

test("海中道路は従来の f1、予備と生の地形から選択し、h1 の地形補正を重ねない", async (t) => {
  const path = [
    { x: -80, z: 160 },
    { x: -70, z: 160 },
  ];
  const mock = t.mock.method(globalThis, "fetch", async (url) =>
    makeResponse(url),
  );
  const out = await streetHeight(base, 0, path, 5000);
  assert.ok(earthworkFor(out)?.profiles.has("3503-1737"));
  assert.equal(mock.mock.callCount(), 1);
  assert.equal(mock.mock.calls[0].arguments[0], "./roads/f1/3503-1737.bin");
  mock.mock.mockImplementation(async () => new Response(null, { status: 404 }));
  assert.equal(await streetHeight(base, 0, path, 5000), base);
  const reserve = () => 0.3;
  const callback = async (f, area, p, limit) => {
    assert.equal(f, base);
    assert.equal(area, 0);
    assert.equal(p, path);
    assert.equal(limit, 300);
    return reserve;
  };
  assert.equal(await streetHeight(base, 0, path, 300, callback), reserve);
  assert.equal(
    await streetHeight(base, 0, path, 300, async () => {
      throw Error("reserve unavailable");
    }),
    base,
  );
  assert.equal(mock.mock.callCount(), 2);
});

test("海岸線をまたぐ補間で水面を持ち上げず、各セルの境界に段差を残さない", () => {
  const nodes = [],
    coast = [];
  for (let i = -396; i <= -384; i++) {
    coast.push(i, 349, 1, 0);
    for (let j = 344; j <= 354; j++)
      nodes.push({ x: i + 0.5, z: j + 0.5, y: 14 });
  }
  const rows = new Map([["local", { nodes, fixed: [], coast }]]);
  const { cover } = reliefPlan(0, route);
  const lower = (x, z) => (z === 347 ? 0 : 7 / 69);
  const f = withRelief(lower, rows, cover, route);
  for (let i = -395; i < -385; i += 0.125) {
    assert.equal(f(i, 347), 0);
    assert.ok(f(i, 347.5) > 7 / 69);
    for (let j = 349; j < 351; j += 0.125) assert.equal(f(i, j), 7 / 69);
    for (let j = 348; j <= 350; j += 0.25) {
      const a = f(i - 1e-8, j - 1e-8),
        b = f(i + 1e-8, j + 1e-8);
      assert.ok(Math.abs(a - b) < 1e-7);
    }
  }
});
