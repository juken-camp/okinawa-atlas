import { test } from "node:test";
import assert from "node:assert/strict";
import { courses } from "../../scripts/roads/courses.mjs";
import { surfaceAt } from "../../scripts/roads/contact.mjs";
import { inspectCourse, ribbonFilter } from "../../scripts/roads/geometry.mjs";

test("首里の歩道出入りで断面間の縁石が高いまま残らない", async () => {
  const c = courses.find((v) => v.id === "shuri");
  await inspectCourse(
    { ...c, metres: 7 },
    ({ g, at, t, length, size, scene }) => {
      const origin = at(t);
      const edge = scene.getObjectByName("road-details");
      const { uv } = edge.geometry.attributes;
      const kerb = surfaceAt(
        edge.geometry,
        origin.x,
        origin.z,
        edge.position.x,
        edge.position.z,
        15,
        69 * edge.scale.x,
      );
      const lane = surfaceAt(g, origin.x, origin.z, 0, 0, 15);
      const visible = ribbonFilter(g);
      const face = (a, b, c, i, j, k) => {
        const v = uv.getY(a) * i + uv.getY(b) * j + uv.getY(c) * k;
        return v >= 0.98 && v < 7.5;
      };
      const { offsetM: o } = g.attributes;
      let tested = 0;
      for (let i = 4 * 20; i <= 10 * 20; i++) {
        const m = i / 20,
          f = m / length,
          u = f * (o.count / 2 - 1);
        const side =
          (1 - (u % 1)) * o.getX(2 * Math.floor(u)) +
          (u % 1) * o.getX(2 * Math.ceil(u));
        const p = at(f).sub(origin).multiplyScalar(69);
        const v = at(f + 0.095 / size)
          .sub(at(f - (0.55 * 0.095) / size))
          .normalize();
        for (const stride of [0, 0.00048 * 69 * Math.sin(m * 4.25)])
          for (const x of [-0.27, 0, 0.27]) {
            const X = p.x + (side + stride + x) * v.z,
              Z = p.z - (side + stride + x) * v.x;
            const top = kerb(X, Z, face);
            if (top == null) continue;
            const floor = lane(X, Z, visible);
            assert.ok(Number.isFinite(floor));
            assert.ok(top - floor < 0.064, m + " m");
            tested++;
          }
      }
      assert.ok(tested > 12, "keep the crossing kerb");
      assert.ok(g.userData.raisedM > 10);
    },
  );
});
