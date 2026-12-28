import { test } from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { roadGeometry } from "../../drive/roads/ribbon.ts";
import { interpolation } from "../../scripts/roads/interpolation.mjs";
import { winding } from "../../scripts/roads/model.mjs";
import { selected, plan, pathAt } from "../../scripts/roads/courses.mjs";

test("急な左右の折れ線で断面の中心と高さを守り、面を反転させない", () => {
  for (const angle of [-113, -90, -72, 64, 90, 110]) {
    const rad = (angle * Math.PI) / 180;
    const at = (t) => {
      const m = Math.min(1, Math.max(0, t)) * 90 - 45;
      return new Vector3(
        12 + (m < 0 ? m : m * Math.cos(rad)) / 69,
        0,
        6 + (Math.max(0, m) * Math.sin(rad)) / 69,
      );
    };
    const g = roadGeometry(at, 90, false, (x, z) => 0.04 * x + 0.05 * z);
    const p = g.attributes.position,
      n = p.count / 2 - 1;
    assert.equal(g.index.count, 6 * n);
    for (let i = 0; i <= n; i++) {
      const a = i * 2,
        q = at(i / n);
      assert.ok(Math.abs((p.getX(a) + p.getX(a + 1)) / 2 - q.x) < 0.00002);
      assert.ok(Math.abs((p.getZ(a) + p.getZ(a + 1)) / 2 - q.z) < 0.00002);
      assert.equal(p.getY(a), p.getY(a + 1));
      assert.ok(Math.abs(p.getY(a) - g.userData.deck(i / n)) < 1e-6);
      assert.ok(
        Math.hypot(p.getX(a) - p.getX(a + 1), p.getZ(a) - p.getZ(a + 1)) * 69 >
          8,
      );
    }
    assert.deepEqual(
      winding(g),
      { flipped: 0, flat: 0, triangles: n * 2 },
      String(angle),
    );
    g.dispose();
  }
});

test("経緯度の丸めに厳しい西側の島でも折れ線を往復できる", () => {
  for (const direction of [-1, 1])
    for (const step of [0, 0.42, 0.71, 1.1]) {
      for (const slope of [-1, 1])
        for (const walk of [false, true]) {
          const points = [
            [0, 0],
            [23 + step, 0],
            [23 + step, slope * 8],
            [45, slope * 8],
            [53, 0],
          ];
          const length = 23 + step + 8 + 22 - step + Math.hypot(8, 8);
          const at = (t) => {
            let d =
              Math.max(0, Math.min(1, direction === 1 ? t : 1 - t)) * length;
            for (let i = 1; i < points.length; i++) {
              const [x, z] = points[i - 1],
                [u, v] = points[i],
                l = Math.hypot(x - u, z - v);
              if (d <= l || i === points.length - 1)
                return new Vector3(
                  -6300 + (x + ((u - x) * d) / l) / 69,
                  0,
                  3150 + (z + ((v - z) * d) / l) / 69,
                );
              d -= l;
            }
          };
          const g = roadGeometry(at, length, walk, () => 0);
          const { flipped, flat } = winding(g);
          assert.equal(flipped + flat, 0);
          assert.ok(g.attributes.normal.array.every(Number.isFinite));
          const { uv, position } = g.attributes;
          for (let i = 0; i < uv.count; i += 2) {
            const metres =
              Math.hypot(
                position.getX(i + 1) - position.getX(i),
                position.getZ(i + 1) - position.getZ(i),
              ) * 69;
            assert.ok(
              Math.abs((uv.getX(i + 1) - uv.getX(i)) * 16.8 - metres) < 0.05,
            );
          }
          g.dispose();
        }
    }
});

test("地図から検索した全行程で反転・退化・案内位置の飛びを検出する", () => {
  for (const c of selected()) {
    const { route } = plan(c),
      { at } = pathAt(route);
    const g = roadGeometry(at, route.length, c.mode === "walk", () => 0);
    const { flipped, flat } = winding(g);
    assert.equal(flipped + flat, 0, c.id);
    for (const [, residual] of interpolation(g))
      assert.ok(residual < 0.02, c.id + " lateral error " + residual);
    const limits = g.userData.traceLimits;
    for (let i = 1; i < limits.length; i++) {
      assert.ok(Number.isFinite(limits[i]) && limits[i] >= 0);
      assert.ok(Math.abs(limits[i] - limits[i - 1]) <= 0.211);
    }
    g.dispose();
  }
});
