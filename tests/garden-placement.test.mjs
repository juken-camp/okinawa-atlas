import test from "node:test";
import assert from "node:assert/strict";
import { eligibleGarden } from "../drive/park-peaks.ts";
import { protectedLand } from "../drive/cover.ts";
import { PARK, CAMPUS } from "../drive/green-spaces.ts";

test("住宅の樹冠は写真の中央と周囲、樹高、被覆を同時に確認する", () => {
  const peak = { x: 0, z: 0, code: 0x34, adjacent: 4, photo: 1 };
  assert.ok(eligibleGarden(peak, 0, 0, 50));
  assert.ok(
    eligibleGarden({ ...peak, code: 0xbf, photo: 3, adjacent: 8 }, 0, 2, 20),
  );
  for (const patch of [
    { code: 0x2f },
    { code: 0xcf },
    { code: 0xb0 },
    { photo: 0 },
    { photo: 4 },
    { adjacent: 3 },
    { adjacent: 9 },
  ]) {
    assert.equal(eligibleGarden({ ...peak, ...patch }, 0, 0, 50), false);
  }
  for (const land of [0, 40, 80]) {
    assert.equal(eligibleGarden(peak, 0, 0, land), false);
  }
  for (const site of [CAMPUS, PARK, 99]) {
    assert.equal(eligibleGarden(peak, site, 0, 50), false);
  }
  for (const plot of [1, 3, 4, 6, 7, 8, 9]) {
    assert.equal(eligibleGarden(peak, 0, plot, 50), false);
  }
});

const box = (x, z, w, d) => [x, z, x + w, z, x + w, z + d, x, z + d];

test("駐車場や道路区域を建物と数えず、道路の専有範囲と建物の内側は保護する", () => {
  const area = protectedLand();
  area.add([box(2, 3, 5, 6)], 1);
  area.add([box(-7, -8, 5, 6)], 1, "rightOfWay");
  assert.equal(area.contains(5, 4), true);
  assert.equal(area.contains(-4, -5), true);
  assert.equal(area.contains(-4, -5, true), false);
  assert.equal(area.nearBuilding(0, 0), false);
  area.add([box(31, -8, 10, 20)], 1.45, "building");
  assert.equal(area.contains(33, 1), true);
  assert.equal(area.contains(30, 1), true);
  assert.equal(area.contains(29, 1), false);
  assert.equal(area.nearBuilding(0, 0), true);
  assert.equal(area.nearBuilding(-1, 0), false);
  assert.equal(area.nearBuilding(0, 20), false);
  assert.equal(area.nearBuilding(0, 19), true);
});

test("座標が負の離島でも区画境界を越えて最も近い建物の辺までを測る", () => {
  const area = protectedLand();
  area.add([box(-182, -174, 54, 7)], 0.75, "building");
  assert.equal(area.nearBuilding(-157, -139), true);
  assert.equal(area.nearBuilding(-157, -134), false);
  assert.equal(area.nearBuilding(-122, -160, 8), false);
  assert.equal(area.nearBuilding(-122, -160, 10), true);
});
