import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { throughRoutes } from "../../scripts/roads/tunnel-routes.mjs";
import { shoreRoutes } from "../../scripts/roads/shore-routes.mjs";
import { transect } from "../../scripts/roads/shore-profile.mjs";

for (const [id, m] of [
  ["coast-walk-rev", 580],
  ["coast-walk-rev", 12480],
  ["coast-walk-rev", 5730],
  ["shore-central-car", 105],
  ["shore-central-car", 130],
  ["shore-ishigaki-w-car", 1080],
]) {
  test(
    id + " " + m + " m 道から海岸までの地面を目の高さより盛り上げない",
    async () => {
      const c = [...throughRoutes(), ...shoreRoutes()].find((c) => c.id === id);
      await inspectCourse({ ...c, metres: m }, async (ctx) => {
        const check = () => {
          const row = transect(ctx, m);
          assert.ok(row);
          assert.ok(
            row.peak < 1.5,
            JSON.stringify([m, row.d, row.y, row.peak]),
          );
          assert.ok(row.angle < 0);
          return row;
        };
        await ctx.update(m / ctx.length);
        const here = check();
        await ctx.update((m - 156) / ctx.length);
        await ctx.update(m / ctx.length);
        assert.deepEqual(check(), here);
      });
    },
  );
}

for (const [id, m] of [
  ["coast-walk-rev", 10880],
  ["coast-walk-rev", 5730],
  ["shore-miyako-s-car", 455],
  ["shore-ishigaki-w-car", 1080],
]) {
  test(id + " " + m + " m 沖の水面に元の地形が戻らない", async () => {
    const c = [...throughRoutes(), ...shoreRoutes()].find((c) => c.id === id);
    await inspectCourse({ ...c, metres: m }, async (ctx) => {
      await ctx.update(m / ctx.length);
      const r = transect(ctx, m);
      assert.ok(r.beyond.length > 20);
      const max = Math.max(...r.beyond.slice(1, 21));
      assert.ok(max < 0.8, JSON.stringify([r.d, r.y, max]));
    });
  });
}

test("うるまの低い岸で路面を海面より下げない", async () => {
  const c = shoreRoutes().find((c) => c.id === "shore-uruma-walk");
  await inspectCourse({ ...c, metres: 180 }, async (ctx) => {
    await ctx.update(180 / ctx.length);
    const row = transect(ctx, 180);
    assert.ok(row.y > 0, JSON.stringify(row.y));
  });
});

for (const [id, m] of [
  ["shore-tokashiki-car", 1205],
  ["shore-kume-e-car", 205],
  ["shore-central-car", 105],
  ["shore-ishigaki-w-car", 1080],
  ["shore-miyako-s-car", 455],
]) {
  test(id + " " + m + " m 水面として塗る位置で海が壁にならない", async () => {
    const course = shoreRoutes().find((r) => r.id === id);
    await inspectCourse({ ...course, metres: m }, async (ctx) => {
      await ctx.update(m / ctx.length);
      const r = transect(ctx, m),
        a = r.foreshore;
      assert.ok(
        a.every((x) => x >= 0 && x < 0.25),
        JSON.stringify([id, r.d, a]),
      );
      for (let i = 1; i < a.length; i++)
        assert.ok(Math.abs(a[i] - a[i - 1]) < 0.12, JSON.stringify(a));
    });
  });
}

for (const [id, m] of [
  ["shore-motobu-walk", 555],
  ["shore-motobu-walk", 805],
  ["shore-motobu-walk", 1755],
  ["shore-kume-e-car", 355],
  ["shore-north-car", 455],
  ["shore-tokashiki-car", 680],
]) {
  test(
    id + " " + m + " m 汀線が近くても車道と歩道の端の下に支持がある",
    async () => {
      const c = shoreRoutes().find((c) => c.id === id);
      await inspectCourse({ ...c, metres: m }, async (ctx) => {
        const t = m / ctx.length;
        await ctx.update(t);
        const r = transect(ctx, m);
        assert.ok(
          r.margin.slice(3).every((gap) => gap >= -0.04 && gap <= 0.65),
          JSON.stringify([r.d, r.margin]),
        );
        // A different town and lane alignment, kept separate from the
        // first five crossing transects above.
        assert.ok(r.water < 0.25, JSON.stringify([r.d, r.foreshore]));
      });
    },
  );
}

test("渡嘉敷の道路から見える小岩礁に渡嘉敷島側の高さを引き継がない", async (testCase) => {
  const { surfaceAt } = await import("../../scripts/roads/contact.mjs");
  const { streetGrid } = await import("../../drive/verge.ts");
  const m = 1205,
    c = shoreRoutes().find((c) => c.id === "shore-tokashiki-car");
  await inspectCourse({ ...c, metres: m }, async (ctx) => {
    const { g, length, at, height } = ctx;
    const t = m / length,
      p = at(t),
      deck = g.userData.deck;
    await ctx.update(t);
    // An independent GSI photo near (+72,-137) m shows a patch of
    // exposed rock. Nearby DEM10B readings top out below 3 m.
    const x = Math.floor((p.x + 72 / 69) / 128) * 128,
      z = Math.floor((p.z - 137 / 69) / 128) * 128;
    const grid = streetGrid(
      x,
      z,
      Math.round(p.x / 2) * 2,
      Math.round(p.z / 2) * 2,
      height,
      { at, length, t, deck },
    );
    const read = surfaceAt(grid, p.x, p.z, x, z, 200);
    const top = [];
    for (let i = 55; i <= 90; i += 2)
      for (let j = -155; j <= -119; j += 2) top.push(read(i, j));
    const max = Math.max(...top);
    testCase.diagnostic(`岩礁の最高点 ${max.toFixed(3)} m`);
    grid.dispose();
    assert.ok(max > 0.1 && max < 3.5, JSON.stringify({ max }));
  });
});
