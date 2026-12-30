import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "three";
import { vehiclePose } from "../drive/flow.ts";
import { ONE_WAY } from "../drive/street-profile.ts";

const rad = Math.PI / 180;
const turn = (x) => Math.atan2(Math.sin(x), Math.cos(x));
const length = 400;
const corner = 186.239;
function road(degrees) {
  const a = degrees * rad;
  return {
    at(t) {
      assert.ok(t >= 0 && t <= 1);
      const m = t * length, u = Math.max(0, m - corner);
      return new Vector3(
        -3915 + (Math.sin(a) * u) / 69,
        0,
        2624 - (m - u + Math.cos(a) * u) / 69,
      );
    },
    widthAt: (m) => m < corner + 0.44 ? 6 : 7,
    tagsAt: (m) => m < corner + 0.44 ? 0 : 64,
    deck: (t) => (t * length * 0.04) / 69,
    length,
  };
}
const baseLengths = [2.3, 2.54, 2.64];
const separation = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) * 69;

test("宮古島の103度の折れ点で両方向の車体が途切れず、前輪が旋回と同じ向きに進む", () => {
  const route = road(103.18);
  for (const d of [-1, 1]) {
    for (const base of baseLengths) {
      const at = (m) => vehiclePose(route, corner + d * m, d, base);
      const held = at(0);
      for (let i = -100; i <= 100; i++) {
        const m = i / 20;
        const a = at(m - 0.05), p = at(m), b = at(m + 0.05);
        assert.ok(a && p && b);
        const advance = separation(a, b);
        assert.ok(advance > 0.03 && advance < 0.13);
        const yaw = turn(b.yaw - a.yaw);
        assert.ok(Math.abs(yaw) < 2.5 * rad);
        if (Math.abs(m) < 1.5) {
          assert.ok(yaw * d < 0 && p.steering * d < 0);
        }
        // Trace the front axle itself. A car rotating about its midpoint
        // can move the tyres sideways even if the centre moves smoothly.
        const delta = (name, trig) =>
          (b[name] - a[name]) * 69 - (base / 2) * (trig(b.yaw) - trig(a.yaw));
        const actual = Math.atan2(-delta("x", Math.sin), -delta("z", Math.cos));
        assert.ok(Math.abs(turn(actual - p.yaw - p.steering)) < 23 * rad);
        assert.ok(Math.abs(p.pitch - d * Math.atan(0.04)) < 1e-10);
      }
      assert.deepEqual(at(0), held);
    }
  }
});

test("車線幅の切り替わりでも横へ跳ばず、歩行者の除外判定には従来の位置を渡す", () => {
  const route = road(0);
  for (const d of [-1, 1]) {
    for (let i = -60; i <= 60; i++) {
      const m = corner + i / 10;
      const p = vehiclePose(route, m, d, 2.54);
      const q = vehiclePose(route, m + 0.01, d, 2.54);
      assert.ok(Math.abs(p.x - q.x) * 69 < 0.002);
      assert.ok(Math.abs(turn(p.yaw - q.yaw)) < 0.001);
      const offset = (s) => route.widthAt(m + s) === 6 ? 1.26 : 1.715;
      const expected = (offset(-2.9) + 2 * offset(-1.42) + 4 * offset(0)
        + 2 * offset(1.42) + offset(2.9)) / 10;
      assert.ok(Math.abs(p.lane - d * expected) < 1e-10);
    }
  }
});

test("通行可能区間の端と折り返しを区別し、一方通行をまたいで向きを読まない", () => {
  const route = road(0);
  for (const m of [3.1, length - 3.1]) {
    const p = vehiclePose(route, m, -1, 2.3);
    assert.ok(p);
    assert.ok(Math.abs(p.z - route.at(m / length).z) < 1e-9);
    assert.ok(Math.abs(p.steering) < 1e-8);
  }
  const edge = { ...road(90), tagsAt: (m) => m >= corner ? ONE_WAY : 0 };
  const p = vehiclePose(edge, corner - 3.1, -1, 2.3);
  assert.ok(p && Math.abs(p.steering) < 1e-8);
  assert.equal(vehiclePose(edge, corner - 2.8, -1, 2.3), undefined);
  assert.equal(vehiclePose(road(180), corner, -1, 2.3), undefined);
});
