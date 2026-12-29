import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { Vector3 } from "three";
import catalog from "../../drive/roads/earthwork-index.json" with { type: "json" };
import {
  decodeEarthwork,
  streetEarthwork,
} from "../../drive/roads/earthwork.ts";
import {
  withEarthwork,
  earthworkFor,
} from "../../drive/roads/earthwork-field.ts";
import { recut, streetGrid } from "../../drive/verge.ts";
import { focusTerrain } from "../../drive/roads/visibility.ts";

const id = "3503-1737";
const bytes = readFileSync("public/roads/f1/" + id + ".bin");
const data = JSON.parse(gunzipSync(bytes));
const [row, start, ...shifts] = data[3].find(([, , ...levels]) =>
  levels.some((v) => v >= 50),
);
const col = shifts.findIndex((v) => v >= 50);
const point = { x: (start + col + 0.5) / 16, z: (row + 0.5) / 16 };
const path = [
  { ...point, x: point.x - 155 },
  { ...point, x: point.x + 155 },
];
const base = () => 1 / 69;

test("a versioned sparse page places 5 cm shifts at GSI pixel centres, without extrapolation", () => {
  for (const [key, spec] of Object.entries(catalog)) {
    const file = readFileSync("public/roads/f1/" + key + ".bin");
    assert.equal(createHash("sha256").update(file).digest("hex"), spec.sha256);
    assert.ok(file.length < 65536);
    const packet = JSON.parse(gunzipSync(file));
    const sample = decodeEarthwork(key, packet);
    const source = readFileSync("public/roads/b2/" + key + ".bin");
    assert.equal(sample.profile.id, key);
    assert.deepEqual(sample.profile.packet, JSON.parse(gunzipSync(source)));
    assert.equal(decodeEarthwork(key, packet.slice(0, 4)).profile, undefined);
    for (const invalid of [
      null,
      [],
      [1, "", 2, []],
      [2, "bad", 12, [{}]],
      [2, "f".repeat(64), -4, [{}]],
      [2, "f".repeat(64), 1, []],
    ]) {
      assert.equal(
        decodeEarthwork(key, [...packet.slice(0, 4), invalid]),
        undefined,
      );
    }
    for (const [z, x, ...values] of packet[3])
      for (const [i, v] of values.entries())
        assert.ok(
          Math.abs(69 * sample((x + i + 0.5) / 16, (z + 0.5) / 16) - v / 20) <
            1e-10,
        );
  }
  const [x, z] = catalog[id].bounds;
  const tile = [
    1,
    id,
    0,
    [
      [z, x, 20, 40],
      [z + 1, x, 0, 20],
    ],
  ];
  const field = decodeEarthwork(id, tile);
  assert.equal(field((x - 1) / 16, z / 16), 0);
  assert.equal(field((x + 2) / 16, (z + 1) / 16), 0);
  assert.ok(Math.abs(69 * field((x + 1) / 16, (z + 1) / 16) - 1) < 1e-9);
});
test("reject mixed regions, stale versions, ragged spans and unsorted shifts atomically", () => {
  const [x, z, r, b] = catalog[id].bounds;
  for (const header of [
    [0, id, 0],
    [1, id, 1],
    [1, "other", 0],
  ]) {
    assert.equal(decodeEarthwork(id, [...header, data[3]]), undefined);
  }
  for (const rows of [
    [],
    [[z, x]],
    [[z, r, 1, 1]],
    [[z, x - 1, 0]],
    [[b + 1, x, 4]],
    [[z, x, 0.5]],
    [[z, x, -1]],
    [[z, x, 255]],
    [[z, x, NaN]],
    [
      [z, x, 4, 2],
      [z, x + 1, 3],
    ],
    [
      [z + 1, x, 2],
      [z, x, 4],
    ],
  ])
    assert.equal(decodeEarthwork(id, [1, id, 0, rows]), undefined);
});
test("skip distant streets and islands, allow a long segment straddling the page", async (t) => {
  const get = t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, "./roads/f1/" + id + ".bin");
    return new Response(bytes);
  });
  for (const [area, points] of [
    [1, path],
    [0, [point]],
    [0, [path[0], { x: 0, z: 0 }].map((p) => ({ ...p, z: 0 }))],
  ]) {
    assert.equal(await streetEarthwork(base, area, points), base);
  }
  assert.equal(get.mock.callCount(), 0);
  const adjusted = await streetEarthwork(base, 0, path, 2000);
  assert.equal(get.mock.callCount(), 1);
  assert.equal(earthworkFor(adjusted).base, base);
  assert.equal(earthworkFor(base), undefined);
  assert.ok(
    Math.abs(69 * adjusted(point.x, point.z) - 1 - shifts[col] / 20) < 1e-10,
  );
  assert.equal(adjusted(0, 0), base());
});
test("failed, corrupted and late reads leave a visit on its original datum", async (t) => {
  let send, signal;
  const get = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(null, { status: 404 }),
  );
  assert.equal(await streetEarthwork(base, 0, path), base);
  const corrupted = Buffer.from(bytes);
  corrupted[14] ^= 1;
  get.mock.mockImplementation(async () => new Response(corrupted));
  assert.equal(await streetEarthwork(base, 0, path), base);
  get.mock.mockImplementation(
    (_, opts) =>
      new Promise((resolve) => {
        send = resolve;
        signal = opts.signal;
      }),
  );
  const timed = await streetEarthwork(base, 0, path, 5);
  assert.equal(timed, base);
  assert.ok(signal.aborted);
  send(new Response(bytes));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(earthworkFor(timed), undefined);
  assert.equal(timed(point.x, point.z), 1 / 69);
});

function synthetic(origin = 0) {
  const cx = origin + 64,
    cz = origin + 64;
  const field = withEarthwork(
    () => 0,
    [
      (x, z) =>
        Math.abs(x - cx + 0.4 * (z - cz)) < 0.37 && Math.abs(z - cz) < 1.6
          ? 4 / 69
          : 0,
    ],
  );
  const at = (t) => new Vector3(cx + 0.3, 0, cz + t * 1.5 - 0.75);
  let h = 3.1;
  const deck = (t) => (h + 0.65 * t) / 69;
  const grid = streetGrid(origin, origin, cx, cz, field, {
    at,
    deck,
    length: 103,
    t: 0.5,
  });
  const move = (level) => {
    h = level;
    recut(deck);
  };
  return { grid, at, deck, move };
}

function topology(grid) {
  const pos = grid.getAttribute("position");
  const normal = grid.getAttribute("normal");
  const idx = grid.index.array;
  const n =
    (grid.parameters.widthSegments + 1) * (grid.parameters.heightSegments + 1);
  assert.ok(pos.count > n);
  const edges = new Map();
  function edge(a, b) {
    if (a < n && b < n) return;
    const key = a < b ? a * pos.count + b : b * pos.count + a;
    const old = edges.get(key) || 0;
    assert.ok(old === 0 || old === (a < b ? -1 : 1));
    edges.set(key, old === 0 ? (a < b ? 1 : -1) : 2);
  }
  let area = 0;
  for (let k = 0; k < idx.length; k += 3) {
    const a = idx[k],
      b = idx[k + 1],
      c = idx[k + 2];
    const u = pos.getX(b) - pos.getX(a),
      v = pos.getZ(b) - pos.getZ(a);
    const x = pos.getX(c) - pos.getX(a),
      z = pos.getZ(c) - pos.getZ(a);
    assert.ok(v * x - u * z > 0, "flipped or collapsed terrain face");
    area += (v * x - u * z) * 0.5;
    edge(a, b);
    edge(b, c);
    edge(c, a);
  }
  assert.ok(Math.abs(area - 128 * 128) < 0.0001);
  for (const count of edges.values()) assert.equal(count, 2);
  for (let k = 0; k < pos.count; k++) {
    const size = Math.hypot(normal.getX(k), normal.getY(k), normal.getZ(k));
    assert.ok(normal.getY(k) > 0 && Math.abs(size - 1) < 1e-5);
    assert.ok(Number.isFinite(pos.getY(k)));
  }
}
test("mixed shoreline faces share vertices and partition the original tile after reordering", () => {
  const { grid, deck, at } = synthetic(-128);
  topology(grid);
  const order = grid.index.version;
  focusTerrain(deck, at(0.91));
  assert.ok(grid.index.version > order);
  topology(grid);
  grid.dispose();
  const last = grid.index.version;
  focusTerrain(deck, at(0.1));
  assert.equal(grid.index.version, last);
});
test("shoulders follow real recuts, without a spurious first upload or residual height", () => {
  const { grid, move } = synthetic();
  const p = grid.attributes.position;
  const start = p.version;
  const initial = p.array.slice();
  move(3.1);
  assert.equal(p.version, start);
  move(1.4);
  assert.equal(p.version, start + 1);
  const n =
    (grid.parameters.widthSegments + 1) * (grid.parameters.heightSegments + 1);
  assert.ok(p.array.some((v, k) => k >= n * 3 && initial[k] !== v));
  topology(grid);
  move(3.1);
  assert.deepEqual(p.array, initial);
  grid.dispose();
  move(0.2);
  assert.equal(p.version, start + 2);
});

import { refineCoast } from "../../drive/roads/shore-patch.ts";
import { BufferGeometry, Float32BufferAttribute } from "three";
test("海側の裾には、切り下げる前の陸上の標高を持ち越さない", () => {
  const patch = refineCoast([0, 0.05], [0, 0.05], 0, 0, (x, z) =>
    x < 0.033 ? 1.1 / 69 : 0,
  );
  const g = new BufferGeometry();
  const n = 4 + patch.vertices;
  g.setAttribute(
    "position",
    new Float32BufferAttribute(new Float32Array(n * 3), 3),
  );
  g.setAttribute("uv", new Float32BufferAttribute(new Float32Array(n * 2), 2));
  const p = g.attributes.position;
  const shore = (y) => {
    p.setY(0, 2.7 / 69);
    p.setY(2, 2.7 / 69);
    p.setY(1, y / 69);
    p.setY(3, y / 69);
    patch.update(g, true);
    for (let i = 4; i < n; i += 2) {
      assert.ok(p.getY(i) > 2 / 69, "support where the measured rise exists");
      assert.ok(
        Math.abs(69 * p.getY(i + 1) - y) < 0.001,
        "sea-side foot meets the adjacent surface",
      );
    }
  };
  shore(0);
  shore(0.1);
  p.setY(1, 1 / 69);
  p.setY(3, 1 / 69);
  patch.update(g, false);
  for (let i = 4; i < n; i += 2)
    assert.ok(
      p.getY(i + 1) > 1 / 69,
      "preserve the original slope on dry ground",
    );
  g.dispose();
});
