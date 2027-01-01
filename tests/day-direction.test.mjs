import { test } from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { sunDirection, fillDirection } from "../drive/sun.ts";
import { localInstant, skyPosition } from "../drive/solar-time.ts";

test("固定昼の高度と影の長さを保ち、県内の実際の夏の光線に合わせる", () => {
  const day = sunDirection(false, false);
  const fill = fillDirection(false);
  assert.equal(day.y, fill.y);
  assert.ok(Math.abs((Math.asin(day.y) * 180) / Math.PI - 47.85645) < 0.001);
  assert.ok(Math.abs(day.length() - 1) < 1e-10);
  for (const [lat, lon, date, time] of [
    [26.21, 127.68, "06-02", "15:32"],
    [24.33, 124.16, "05-25", "15:43"],
    [24.81, 125.28, "05-27", "15:39"],
    [26.61, 127.99, "06-04", "15:32"],
    [26.36, 126.78, "06-03", "15:36"],
    [27.04, 127.96, "06-07", "15:33"],
  ]) {
    // Illustrative preset. It does not bind every island to one time.
    const { x, y, z } = skyPosition(localInstant("2027-" + date, time), {
      lat,
      lon,
    });
    assert.ok(day.angleTo(new Vector3(x, y, z)) < Math.PI / 360);
  }
});

test("曇天・月明かりの補助光と実証区間の既存方位を維持する", () => {
  const sky = fillDirection(false);
  assert.ok(Math.abs(sky.x / sky.z - 4 / 3) < 1e-10 && sky.x < 0);
  const pilot = sunDirection(true, false);
  assert.deepEqual(fillDirection(true), pilot);
  assert.ok(Math.abs(pilot.x / pilot.z + 1.42 / 1.53) < 1e-10 && pilot.z > 0);
});
