import { test } from "node:test";
import assert from "node:assert/strict";
import { blockSurvey, sameBlock } from "../drive/block-survey.ts";
import { appearance } from "../drive/frontage.ts";
import { roofSamples } from "../drive/sky-exposure.ts";
import { wallGrid } from "../drive/reflection-grid.ts";

function survey() {
  const b = [9, 0, 0, 24, 0, 24, 18, 0, 18];
  const ring = [
    { x: -9, y: 4 },
    { x: 8, y: 4 },
    { x: 8, y: 14 },
    { x: -9, y: 14 },
  ];
  const mirror = {
    ring,
    sign: 1,
    seed: 143,
    style: appearance(b, 143),
    floor: 17.2,
    height: 9,
    rise: 0,
  };
  const next = ring.map((p) => ({ ...p, x: p.x + 22 }));
  const door = {
    x: 2,
    z: 2,
    y: 19.4,
    nx: 0,
    nz: -1,
    width: 2.7,
    depth: 3,
    power: 0.63,
    warmth: 0.56,
  };
  return {
    x: 1,
    y: 17,
    z: 6,
    sites: [
      { ring, mirror, y: 26.2, d: 83, b },
      {
        ring: next,
        mirror: { ...mirror, ring: next, seed: 615, floor: 12.9 },
        y: 21.9,
        d: 8,
        b,
      },
    ],
    doors: [door],
  };
}
test("樹木等の遅延到着時、同じ地区の反射・照明を重ねて更新しない", () => {
  const memo = blockSurvey();
  assert.ok(memo.changed(survey()));
  const frame = survey();
  const trim = frame.sites.slice().sort((a, b) => a.d - b.d);
  assert.notEqual(trim[0], frame.sites[0]);
  assert.equal(memo.changed(frame), false);
  assert.equal(memo.reused, 1);
  assert.equal(memo.baked, 1);
  // A new typed array or varying detail budget is not a new survey.
  const retry = structuredClone(frame);
  retry.sites[0].d = 2;
  assert.equal(memo.changed(retry), false);
  const bake = ({ x, y, z, sites }) => {
    const grid = wallGrid();
    for (const { mirror } of sites) grid.add(mirror, Math.round(y));
    grid.measureGaps();
    return [roofSamples(x, y, z, sites), grid.data];
  };
  assert.deepEqual(bake(retry), bake(frame));
  memo.clear();
  assert.ok(memo.changed(retry));
});
test("原点、地盤、形、明かり、用途が変われば同じシーク位置でも更新する", () => {
  const before = survey();
  for (const change of [
    (v) => (v.x += 1),
    (v) => (v.y += 0.0001),
    (v) => (v.z += 1),
    (v) => v.sites.pop(),
    (v) => v.sites.reverse(),
    (v) => (v.sites[0].y += 0.01),
    (v) => (v.sites[0].mirror.ring[1].y += 0.0001),
    (v) => (v.sites[0].mirror.ring[1].x -= 0.01),
    (v) => v.sites[0].mirror.ring.reverse(),
    (v) => v.sites[0].mirror.ring.pop(),
    (v) => (v.sites[0].ring = v.sites[0].ring.slice(0, 3)),
    (v) => (v.sites[0].mirror.kind = 6),
    (v) => v.doors.pop(),
    (v) => v.doors.push({ ...v.doors[0] }),
    ...["x", "y", "z", "width", "depth", "nx", "nz", "power", "warmth"].map(
      (k) => (v) => (v.doors[0][k] += 0.001),
    ),
    ...["sign", "floor", "height", "rise", "seed"].map(
      (k) => (v) => (v.sites[1].mirror[k] += 1),
    ),
    ...Object.keys(before.sites[0].mirror.style).map((k) => (v) => {
      const s = v.sites[0].mirror.style;
      s[k] = typeof s[k] === "number" ? s[k] + 1 : !s[k];
    }),
  ]) {
    const after = survey();
    change(after);
    assert.equal(sameBlock(before, after), false);
    assert.equal(sameBlock(after, before), false);
  }
});
