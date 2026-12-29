import test from "node:test";
import assert from "node:assert/strict";
import { stationSearch } from "../../drive/roads/station-search.ts";

// Deliberately scan every centre chord. The nearest edge, the interpolation
// and the strict 0.34-unit capture limit are part of the surface contract.
function exact(path, x, z) {
  let index = -1,
    mix = 0,
    dist = 0.34 ** 2;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i],
      b = path[i + 1],
      dx = b.x - a.x,
      dz = b.z - a.z;
    const u = x - a.x,
      v = z - a.z;
    const t = Math.max(
      0,
      Math.min(1, (u * dx + v * dz) / (dx * dx + dz * dz || 1)),
    );
    const d = (u - t * dx) ** 2 + (v - t * dz) ** 2;
    if (d < dist) {
      index = i;
      dist = d;
      mix = t;
    }
  }
  return index < 0 ? undefined : { index, mix, dist };
}
function check(path, queries) {
  const project = stationSearch(path),
    result = {};
  for (const [x, z] of [...queries, ...queries.toReversed()]) {
    const found = project(x, z, result);
    assert.deepEqual(found ? result : undefined, exact(path, x, z));
  }
}
test("strict radius and first matching chord survive repeated vertices, ties and changes of direction", () => {
  check([], [[0, 0]]);
  check([{ x: 0, z: 1 }], [[0, 1]]);
  const route = [
    [-1, 0],
    [0, 0],
    [0.5, 0],
    [0.5, 0],
    [1, 0],
    [1, 1],
    [0.5, 1],
    [0.5, -1],
    [0, -1],
    [0, 0],
    [-1, 0],
  ].map(([x, z]) => ({ x, z }));
  check(route, [
    [0.99, 0],
    [0.5, 0],
    [0, 0],
    [0.5, 0.5],
    [0.25, 0.25],
    [-0.5, 0.34],
    [-0.5, 0.34 - Number.EPSILON],
    [-0.5, -0.34],
    [-0.5, -0.34 - Number.EPSILON],
    [0, -0.5],
    [500, -375],
  ]);
});
test("clipped and unpruned searches agree bit for bit at bends, cell edges, overlapping routes and island coordinates", () => {
  let r = 912763;
  const random = () =>
    (r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 2 ** 32 - 0.5;
  for (const [x, z] of [
    [0, 0],
    [-5552.5, 3371],
    [-298.125, 199.8671875],
    [383.5, -596],
  ]) {
    const path = Array.from({ length: 817 }, (_, i) => ({
      x: x + Math.sin(i * 0.021),
      z: z + 0.7 * Math.sin(i * 0.033),
    }));
    const queries = Array.from({ length: 800 }, (_, i) => [
      x + (i % 8 === 0 ? 0 : 2.8 * random()),
      z + (i % 9 === 0 ? 0 : 2.1 * random()),
    ]);
    check(path, queries);
  }
});
test("a moving side road does not revisit every station in a 34.5 m grid square for each corner", () => {
  let reads = 0;
  const path = Array.from({ length: 816 }, (_, i) => ({
    get x() {
      reads++;
      return (i * 1.5) / 69;
    },
    get z() {
      reads++;
      return 0;
    },
  }));
  const find = stationSearch(path),
    hit = {};
  assert.ok(reads <= 2 * path.length, String(reads));
  reads = 0;
  for (let i = 0; i < 1000; i++)
    assert.ok(find((100 + i * 0.85) / 69, (i % 2 ? 4 : -4) / 69, hit));
  // A full scan of the original grid needs > 250k station reads here.
  assert.ok(reads === 0, String(reads));
});
test("very short arrivals, the compact limit and the first indexed chord match a full scan", () => {
  for (const n of [2, 3, 8, 16, 17]) {
    const path = Array.from({ length: n }, (_, i) => ({
      x: (i - 2) * 0.023,
      z: -0.501 + 0.014 * Math.sin(i),
    }));
    check(path, [
      [-0.046, -0.501],
      [0, -0.5],
      [0.2, -0.48],
      [0.5, -0.2],
      [1, -0.5],
    ]);
  }
});
