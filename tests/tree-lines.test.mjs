import { test } from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { protectedLand } from "../drive/cover.ts";
import {
  treeLines,
  avenueHeight,
  plantingClearance,
} from "../drive/tree-lines.ts";

test("記録された木は同じ場所の並木補間より優先し、別の設備や零長線を含めない", () => {
  const row = ["grove", -10, 6, 10, 6],
    tree = ["tree", 0.4, 6.2];
  const rows = [
    row,
    tree,
    tree,
    ["tree", 0.35, 6.2],
    ["coast", 0, 0, 22, 22],
    ["grove", 4, 4, 4, 4],
    ["bench", 1, 2],
    ["grove", 10, 6, -10, 6],
  ];
  const a = treeLines(rows, 0, 0, 16);
  assert.deepEqual(a, treeLines(rows.toReversed(), 0, 0, 16));
  assert.equal(a.filter((t) => t.point).length, 1);
  assert.equal(a.filter((t) => !t.point).length, 2);
  assert.ok(
    a[0].point && (a[0].x === 0.4 || a[0].x === 0.35) && a[0].z === 6.2,
  );
  assert.equal(a[1].z, 6);
  assert.equal(a[2].z, 6);
  assert.ok(a[1].x * a[2].x < 0);
});

test("窓をまたぐ長い並木は全線で等間隔、東西を反転・移動しても重複区間で同じ木", () => {
  const row = ["grove", -9050, -15, 55, -15];
  const base = treeLines([row], -3765, -5, 114);
  const other = treeLines([["grove", 55, -15, -9050, -15]], -3730, -5, 114);
  assert.ok(base.length > 32);
  for (const p of base) {
    assert.ok(p.d <= 114 ** 2);
    if (p.d > 75 ** 2) continue;
    const q = other.find((t) => t.seed === p.seed);
    assert.ok(q);
    assert.equal(p.x - 3765, q.x - 3730);
    assert.equal(p.z, q.z);
  }
});

test("松山通りの配信タイルで近い並木を先に選ぶ。後続の木は残す", () => {
  const rows = JSON.parse(
    gunzipSync(readFileSync("public/wayside/3500-1738.bin")),
  );
  const candidates = treeLines(rows, -29480, 23835, 120);
  assert.ok(candidates.length > 12);
  assert.deepEqual(
    candidates,
    treeLines([...rows].reverse(), -29480, 23835, 120),
  );
  assert.ok(candidates.slice(1).every((p, i) => p.d >= candidates[i].d));
  assert.ok(
    candidates.slice(0, 12).some((p) => p.x < 0 && p.z < 0 && !p.point),
  );
  assert.ok(candidates.slice(12).some((p) => p.x < 0 && p.z < 0 && !p.point));
});

test("近くの推定樹高と株ごとの違いを使い、隣の林の23mの高さを植栽に写さない", () => {
  for (const seed of [1, 21354, 605786928, 2 ** 32 - 1]) {
    const h = avenueHeight(0, seed);
    assert.ok(h > 4.5 && h < 6.6);
    assert.ok(avenueHeight(16, seed) < h);
    assert.ok(avenueHeight(255, seed) > h);
    assert.ok(avenueHeight(255, seed) < 9.1);
  }
  assert.notEqual(avenueHeight(0, 1), avenueHeight(0, 1 << 11));
});

test("PLATEAU道路外形と車線の間にある記録木だけを別扱いし、重なる敷地や駐車場は保護", () => {
  const land = protectedLand();
  land.add([[-22, -16, 22, -16, 22, 16, -22, 16]], 0.55, "rightOfWay");
  land.add([[4, -1, 12, -1, 12, 4, 4, 4]], 1.45);
  assert.equal(land.contains(0, 0), true);
  assert.equal(land.contains(0, 0, true), false);
  assert.equal(land.contains(-22.4, 0), true);
  assert.equal(land.contains(-22.4, 0, true), false);
  assert.equal(land.contains(9, 0, true), true);
  assert.equal(land.contains(3, 0, true), true);
  assert.equal(land.contains(9, 0), true);
  assert.equal(land.contains(30, 0), false);
});

test("経路の点の間、ずらした歩行視点、折り返しも保護する", () => {
  const track = [
    { x: 0, z: 0, w: 8, eyeX: -5.4, eyeZ: 0 },
    { x: 0, z: 3, w: 8, eyeX: -5.4, eyeZ: 3 },
    { x: 0, z: 3, w: 8, eyeX: -5.4, eyeZ: 3 },
    { x: 4, z: 3, w: 4, eyeX: 4, eyeZ: 4.5 },
  ];
  for (const line of [track, track.toReversed()]) {
    const allow = plantingClearance(line);
    assert.equal(allow(-6.8, 1.5, 0.55, 1.65), false);
    assert.equal(allow(-7.45, 1.5, 0.55, 1.65), true);
    assert.equal(allow(4.49, -0.5, 0.55, 1.65), false);
    assert.equal(allow(2.7, 4.35, 0.55, 1.65), false);
    assert.equal(allow(0, 17, 0.55, 1.65), true);
  }
});
