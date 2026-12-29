import { test } from "node:test";
import assert from "node:assert/strict";
import { courses } from "../../scripts/roads/courses.mjs";
import { tunnelRoutes } from "../../scripts/roads/tunnel-routes.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { approachHeights } from "../../scripts/roads/road-ends.mjs";

const data = [...courses, ...tunnelRoutes()];
for (const [id, end, metres] of [
  ["tunnel", 1, 18],
  ["pass-takuji-walk-rev", 0, 35],
  ["kouri", 1, 28],
  ["pass-omoto-car", 1, 68],
  ["pass-ginama-car", 1, 78],
  ["pass-umisora-n-car", 0, 19],
  ["pass-okita-car", 1, 50],
]) {
  test(
    id + " 出発・到着地点に続く実在の道が崖にならず、地形にも隠れない",
    async () => {
      const c = data.find((v) => v.id === id);
      await inspectCourse(c, async (ctx) => {
        const { g, length, update } = ctx;
        const n = g.attributes.position.count;
        await update(end);
        const rows = approachHeights(ctx, end);
        assert.ok(
          rows.length > metres,
          "残った区間 " + (rows.length - 1) + " m",
        );
        const start = g.userData.deck(end) * 69;
        assert.ok(
          Math.abs(start - rows[0][1]) < 0.16,
          JSON.stringify({ start, first: rows[0] }),
        );
        if (id === "pass-ginama-car")
          assert.ok(start > 0.1, "海面以下 " + start);
        if (id === "pass-umisora-n-car")
          assert.ok(start < 0, "坑外も海面より低い");
        for (let i = 1; i < rows.length; i++) {
          const [m, h, ground] = rows[i];
          const rise = h - rows[i - 1][1];
          assert.ok(Math.abs(rise) < 0.15, JSON.stringify({ m, rise }));
          assert.ok(ground - h <= 0.02, JSON.stringify({ m, h, ground }));
        }
        await update(1 - end);
        await update(end);
        assert.equal(g.attributes.position.count, n);
        assert.equal(ctx.length, length);
        const repeat = approachHeights(ctx, end);
        assert.equal(repeat.length, rows.length);
        for (const [i, h, ground] of rows) {
          assert.ok(
            Math.abs(repeat[i][1] - h) < 0.01,
            JSON.stringify({ i, h, next: repeat[i] }),
          );
          assert.ok(Math.abs(repeat[i][2] - ground) < 0.01);
        }
      });
    },
  );
}

test("切土で浮く樹木を法面上に配置しない。路外の舗装や遠い斜面には干渉しない", async () => {
  const c = data.find((v) => v.id === "tunnel");
  await inspectCourse(c, async (ctx) => {
    const { g, at, length, update } = ctx;
    await update(1);
    const p = at(1),
      f = p
        .clone()
        .sub(at(1 - 4 / length))
        .normalize();
    // Grove centres measured by capture.mjs ROOTS=1 at the road end.
    const occupied = (m, side, r = 1.2) =>
      g.userData.nearLane(
        p.x + (m * f.x + side * f.z) / 69,
        p.z + (m * f.z - side * f.x) / 69,
        r,
      );
    assert.equal(occupied(17.864, 5.117), true);
    assert.equal(occupied(17.864, 5.117, 0.4), false);
    assert.equal(occupied(17.864, 24.9), false);
  });
});

import { outsideGrades } from "../../scripts/roads/end-slopes.mjs";
for (const id of ["tunnel", "pass-umisora-n-car"])
  test(id + " 並走路と取り付けの左右で地面にねじ込まれない", async () => {
    const c = data.find((v) => v.id === id);
    await inspectCourse(c, async (ctx) => {
      for (const end of [0, 1]) {
        await ctx.update(end);
        const q = outsideGrades(ctx, end);
        assert.ok(q.n >= 10);
        assert.ok(q.peak < 21, JSON.stringify(q));
      }
    });
  });

import { throughRoutes } from "../../scripts/roads/tunnel-routes.mjs";
test("短くした坑外の補間を越えた斜面で勾配に急な折れを残さない", async () => {
  const c = throughRoutes().find((q) => q.id === "coast-car-rev");
  await inspectCourse(c, async ({ g, length, update }) => {
    for (const m of [0, 435, 870, 1310, 1800]) await update(m / length);
    const p = g.attributes.position,
      n = p.count / 2 - 1,
      step = length / n;
    const y = (i) => p.getY(2 * i) * 69;
    let peak = 0;
    for (let i = 2; i * step < 1600; i++)
      peak = Math.max(
        peak,
        (100 * Math.abs(y(i) - 2 * y(i - 1) + y(i - 2))) / step,
      );
    assert.ok(peak < 5, JSON.stringify({ peak }));
  });
});
