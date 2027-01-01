import { test } from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { localInstant, skyPosition } from "../drive/solar-time.ts";
import { sunDirection } from "../drive/sun.ts";

test("固定の夕日は沖縄の西側。那覇と各島で実現し得る光線に揃う", () => {
  // The illustrative preset has no date. Compare to a physically possible
  // ray, including the sign convention for the forward and east axes.
  for (const pilot of [false, true]) {
    const d = sunDirection(pilot, true);
    assert.ok(d.x < 0 && d.y > 0 && Math.abs(d.length() - 1) < 1e-10);
    assert.ok(Math.abs(Math.asin(d.y) * 180 / Math.PI - 6.06445) < 0.001);
    for (const [lat, lon, time] of [
      [26.21, 127.68, "17:48"],
      [26.61, 127.99, "17:47"],
      [26.36, 126.78, "17:52"],
      [24.81, 125.28, "17:59"],
      [24.33, 124.16, "18:04"],
    ]) {
      const { x, y, z } = skyPosition(localInstant("2027-02-12", time), {
        lat,
        lon,
      });
      assert.ok(d.angleTo(new Vector3(x, y, z)) < Math.PI / 180);
    }
  }
});
