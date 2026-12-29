import { test } from "node:test";
import assert from "node:assert/strict";
import { courses } from "../../scripts/roads/courses.mjs";
import { surfaceAt } from "../../scripts/roads/contact.mjs";
import { inspectCourse, ribbonFilter } from "../../scripts/roads/geometry.mjs";

// A fallback traffic car is a proxy for footprint only. The eye uses
// tour.ts's forward look, while traffic.ts aligns to a symmetric chord.
test("石垣の左折で前後輪が縁石に乗り上げず、舗装された歩道を横切らない", async () => {
  const course = courses.find((c) => c.id === "ishigaki");
  await inspectCourse(
    { ...course, metres: 159 },
    ({ g, at, scene, t, length, size }) => {
      const origin = at(t);
      const ray = (mesh) =>
        surfaceAt(
          mesh.geometry,
          origin.x,
          origin.z,
          mesh.position.x,
          mesh.position.z,
          18,
          69 * mesh.scale.x,
        );
      const lane = surfaceAt(g, origin.x, origin.z, 0, 0, 18);
      const visible = ribbonFilter(g);
      const edge = scene.getObjectByName("road-details"),
        uv = edge.geometry.attributes.uv;
      const kerb = ray(edge),
        sheet = ray(scene.getObjectByName("road-pavement"));
      const curbFace = (a, b, c, i, j, k) => {
        const v = uv.getY(a) * i + uv.getY(b) * j + uv.getY(c) * k;
        return v >= 0.98 && v < 7.5;
      };
      const { offsetM: o } = g.attributes;
      let probes = 0;
      for (let j = 157 * 20; j <= 163 * 20; j++) {
        const m = j / 20,
          f = m / length,
          u = f * (o.count / 2 - 1);
        const offset =
          o.getX(2 * Math.floor(u)) +
          (o.getX(2 * Math.ceil(u)) - o.getX(2 * Math.floor(u))) * (u % 1);
        assert.ok(
          offset > 1.28,
          "keep the driver on the original side of the road",
        );
        const p = at(f).sub(origin).multiplyScalar(69);
        for (const [ahead, back] of [
          [0.095 / size, (0.55 * 0.095) / size],
          [2 / length, 2 / length],
        ]) {
          const v = at(f + ahead)
            .sub(at(f - back))
            .normalize();
          for (const z of [-1.34, 1.34])
            for (const x of [-0.91, -0.79, 0.79, 0.91]) {
              const X = p.x + z * v.x + (offset + x) * v.z;
              const Z = p.z + z * v.z - (offset + x) * v.x;
              const asphalt = lane(X, Z, visible),
                cap = kerb(X, Z, curbFace),
                slab = sheet(X, Z);
              const key = m + " m, " + z + " m, " + x + " m";
              assert.ok(Number.isFinite(asphalt), "missing asphalt " + key);
              assert.ok(
                cap == null || cap - asphalt < 0.064,
                "raised kerb " + key,
              );
              assert.ok(
                slab == null || slab - asphalt < 0.01,
                "footway " + key,
              );
              probes++;
            }
        }
      }
      assert.equal(probes, 1936);
      // The correction must not work by omitting the raised footway.
      assert.ok(g.userData.raisedM > 10);
    },
  );
});
