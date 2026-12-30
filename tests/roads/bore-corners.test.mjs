import test from "node:test";
import assert from "node:assert/strict";
import {
  limitBoreApproaches,
  maxGradeStep,
} from "../../drive/roads/corner-grades.ts";
import {
  approachRoutes,
  reverseApproaches,
} from "../../scripts/roads/approach-routes.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";

const step = 1.5;
function turns(starts) {
  const points = [],
    heights = [];
  let x = 0,
    z = 0,
    heading = 0;
  for (let i = 0; i <= 180; i++) {
    const bend = starts.some((j) => i > j && i <= j + 12) ? 0.07 : 0;
    x += step * Math.sin(heading + bend / 2);
    z += step * Math.cos(heading + bend / 2);
    heading += bend;
    const h = 30 + i * step * 0.12;
    heights.push(h);
    for (const side of [-8.4, 8.4])
      points.push(
        (x + side * Math.cos(heading)) / 69,
        h / 69,
        (z - side * Math.sin(heading)) / 69,
      );
  }
  return { points, heights };
}

function excess(p, y, i, step) {
  return Math.abs(y[i] - y[i - 1]) - 69 * maxGradeStep(p, step, i);
}

test("切通しの内側の急勾配だけを抑え、別の坑口とその接線を保つ", () => {
  const { points, heights } = turns([36, 124]);
  const before = heights.slice();
  assert.ok(excess(points, before, 40, step) > 0.01);
  assert.ok(excess(points, before, 128, step) > 0.01);
  limitBoreApproaches(points, heights, step, new Set([40]));
  assert.deepEqual(heights.slice(0, 90), before.slice(0, 90));
  assert.equal(heights.at(-1), before.at(-1));
  for (let i = 90; i < heights.length; i++)
    assert.ok(excess(points, heights, i, step) < 1e-5);
  const first = heights.findIndex((h, i) => before[i] !== h);
  assert.ok(first > 90);
  const touching = before.slice();
  limitBoreApproaches(points, touching, step, new Set([40, first - 1]));
  assert.deepEqual(touching, before);
});

test("補正が始終点に届く場合はその区間を動かさず、直線の縦断も維持する", () => {
  for (const starts of [[], [0, 168]]) {
    const { points, heights } = turns(starts);
    const before = heights.slice();
    limitBoreApproaches(points, heights, step, new Set());
    assert.deepEqual(heights, before);
  }
});

for (const c of [approachRoutes(), reverseApproaches()].map((routes) =>
  routes.find((r) => r.id.startsWith("approach-takuji")),
))
  test(`${c.id} タクジの両取付けで路面の各三角形の勾配を保つ`, async () => {
    await inspectCourse(c, async ({ g, length, update }) => {
      const p = g.attributes.position,
        n = p.count / 2 - 1;
      const at = (i) => p.getY(2 * i) * 69;
      const initial = Array.from({ length: n + 1 }, (_, i) => at(i));
      for (const t of [0, 0.5, 1, 0.25]) await update(t);
      assert.ok(g.userData.boreFit?.some(Boolean));
      for (let i = 1; i <= n; i++) {
        assert.equal(at(i), initial[i]);
        assert.equal(p.getY(2 * i), p.getY(2 * i + 1));
        assert.ok(Math.abs(at(i) / 69 - g.userData.deck(i / n)) < 1e-7);
        assert.ok(excess(p.array, initial, i, length / n) < 0.00005, String(i));
      }
    });
  });
