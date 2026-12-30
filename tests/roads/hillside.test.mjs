import test from "node:test";
import assert from "node:assert/strict";
import { gradeTargets } from "../../drive/roads/grade-targets.ts";
import { inspectCourse, sharedTerrain } from "../../scripts/roads/geometry.mjs";
import { pathAt, plan, courses } from "../../scripts/roads/courses.mjs";
import { shoreRoutes } from "../../scripts/roads/shore-routes.mjs";

const run = Array.from({ length: 25 }, (_, i) => ({
  x: i / 4,
  z: 0.5,
  raw: 20,
  delta: 0,
}));
const controls = [10, 17, 24, 31, 38, 45].map((y, i) => ({
  x: i + 0.5,
  z: 0.5,
  y,
}));
const fit = (points, nodes = run) =>
  gradeTargets(nodes, new Map([["tile", { nodes: points }]]), 17.25);

test("上りと下りで同じ斜面を推定し、単一の極値や海際、記録の途切れを除く", () => {
  const a = fit(controls),
    b = fit([...controls].reverse(), [...run].reverse());
  assert.ok(a && b);
  assert.equal(a.strength[0], 0);
  assert.equal(a.strength[12], 1);
  assert.equal(a.target[12], 7.5);
  assert.deepEqual(a.target, b.target.reverse());
  assert.deepEqual(a.strength, b.strength.reverse());
  for (const points of [
    controls.slice(0, 3),
    controls.map((p) => ({ ...p, z: p.z + 0.14 })),
    controls.map((p, i) => ({ ...p, y: i === 2 ? 35 : 16 })),
    controls.map((p, i) => ({ ...p, y: i * 4 + 12 })),
    controls.map((p) => ({ ...p, y: 3 })),
    controls.filter((_, i) => i !== 2),
  ])
    assert.equal(fit(points), undefined);
});

test("往復が重なると地表の同じ点を一方の登坂の根拠にしない", () => {
  assert.equal(
    fit(controls, [...run, ...run.slice(0, -1).reverse()]),
    undefined,
  );
});

const geruma = shoreRoutes().find((c) => c.id === "shore-tokashiki-walk");
for (const c of [geruma, courses.find((c) => c.id === "kume-school")])
  test(
    c.id + "の斜面の有無を全行程で比較し、経路を逆にしても同じ地表へ戻る",
    async () => {
      const { route } = plan(c),
        { points, at } = pathAt(route);
      const raw = sharedTerrain(c.area, points),
        opts = { hillside: true };
      const a = sharedTerrain(c.area, points, [], opts),
        b = sharedTerrain(c.area, [...points].reverse(), [], opts);
      let changed = 0;
      for (let m = 0; m <= route.length; m += 4) {
        const { x, z } = at(m / route.length);
        const value = a(x, z);
        if (Math.abs(raw(x, z) - value) * 69 > 0.01) changed++;
        assert.ok(
          Math.abs(value - b(x, z)) * 69 < 0.001,
          JSON.stringify({ m, d: (value - b(x, z)) * 69 }),
        );
      }
      assert.ok(changed > 20);
      // At every cell seam within 2 scene units of the route, the two
      // independently computed corners should join to within 1 mm.
      const visited = new Set();
      for (let m = 0; m <= route.length; m += 28) {
        const { x, z } = at(m / route.length);
        for (let i = Math.floor(x) - 2; i <= Math.ceil(x) + 2; i++) {
          for (let j = Math.floor(z) - 2; j <= Math.ceil(z) + 2; j++) {
            const key = i + ":" + j;
            if (visited.has(key)) continue;
            visited.add(key);
            const eps = 1e-8;
            for (let k = 0; k < 4; k++) {
              const y = j + k * 0.25,
                x = i + k * 0.25;
              const dx = 69 * Math.abs(a(i - eps, y) - a(i + eps, y));
              const dz = 69 * Math.abs(a(x, j - eps) - a(x, j + eps));
              assert.ok(
                dx < 0.001 && dz < 0.001,
                JSON.stringify({ i, j, k, dx, dz }),
              );
            }
          }
        }
      }

      await inspectCourse(
        c,
        async ({ g, length, update }) => {
          const n = g.attributes.position.count / 2 - 1;
          const pos = () =>
            Array.from(
              { length: n + 1 },
              (_, i) => g.userData.deck(i / n) * 69,
            );
          const before = pos();
          for (let k = 1; k <= n; k++)
            assert.ok(
              (Math.abs(before[k] - before[k - 1]) * n) / length < 0.1451,
            );
          await update(0.88);
          await update(0.15);
          await update(0.88);
          assert.deepEqual(pos(), before);
        },
        { sharedHeight: true, hillside: true },
      );
    },
  );
