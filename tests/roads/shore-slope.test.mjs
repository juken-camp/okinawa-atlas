import assert from "node:assert/strict";
import test from "node:test";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { transect } from "../../scripts/roads/shore-profile.mjs";
import { shoreReturn } from "../../scripts/roads/shore-return.mjs";
import { shoreRoutes } from "../../scripts/roads/shore-routes.mjs";
import { throughRoutes } from "../../scripts/roads/tunnel-routes.mjs";
for (const [id, probes] of [
  ["shore-motobu-walk", [2330, 2830, 2855, 2880]],
  ["shore-kume-e-car", [355]],
  ["shore-itoman-car", [305]],
  ["coast-walk-rev", [11355]],
]) {
  const c = [...shoreRoutes(), ...throughRoutes()].find((a) => a.id === id);
  test(id + " 海へ降りる坂を水際で止め、舗装の支えを残す", async () => {
    await inspectCourse({ ...c, metres: probes[0] }, async (ctx) => {
      for (const m of probes) {
        await ctx.update(m / ctx.length);
        const r = transect(ctx, m);
        const reason = JSON.stringify({
          m,
          d: r.d,
          margin: r.margin,
          shore: r.foreshore,
        });
        for (const [i, y] of r.foreshore.entries()) {
          assert.ok(y >= 0 && y < 0.25, reason);
          if (i) assert.ok(Math.abs(y - r.foreshore[i - 1]) < 0.12, reason);
        }
        assert.ok(
          r.margin.slice(3).every((g) => g >= -0.04 && g < 0.65),
          reason,
        );
      }
    });
  });
}

for (const [id, m] of [
  ["shore-motobu-walk", 2855],
  ["coast-walk-rev", 580],
]) {
  const c = [...shoreRoutes(), ...throughRoutes()].find((a) => a.id === id);
  test(id + " 海側の舗装端の2cm以内に支えを残す", async () => {
    await inspectCourse(
      { ...c, metres: m },
      async (ctx) => {
        await ctx.update(m / ctx.length);
        const rows = shoreReturn(ctx, m);
        assert.ok(rows.length >= 60);
        const gaps = rows.filter((r) => r.miss > 0);
        assert.deepEqual(gaps, [], JSON.stringify(gaps[0]));
      },
      { trackArms: true },
    );
  });
}
