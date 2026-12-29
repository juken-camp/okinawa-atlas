// The 5 m / 10 m meshes are related GSI sources, not a survey of the
// pavement. Compare only ordinary ground. Kume uses the original 10B.
import assert from "node:assert/strict";
import test from "node:test";
import { inspectCourse, terrain } from "../../scripts/roads/geometry.mjs";
import { courses } from "../../scripts/roads/courses.mjs";
import { throughRoutes } from "../../scripts/roads/tunnel-routes.mjs";
import { shoreRoutes } from "../../scripts/roads/shore-routes.mjs";
import { shoreContact } from "../../scripts/roads/shore-contact.mjs";
const panel = [...courses, ...throughRoutes(), ...shoreRoutes()];
for (const [id, m, level] of [
  ["coast-walk-rev", 5730, 4.95],
  ["shore-kume-e-car", 355, 2.23],
  ["shore-motobu-walk", 2855, 2.2],
  ["shuri", 3150, 50.8],
]) {
  test(
    id + " 沿道と路面に同じ高さを渡し、広域地形の誤差を縮める",
    async (t) => {
      const c = panel.find((c) => c.id === id);
      await inspectCourse(
        { ...c, metres: m },
        async ({ g, height, at, length, requests, preload }) => {
          const { x, z } = at(m / length),
            y = 69 * height(x, z);
          const base = 69 * terrain(c.area)(x, z),
            road = 69 * g.userData.deck(m / length) - 0.138;
          const note = JSON.stringify({ id, m, level, base, y, road });
          t.diagnostic(note);
          assert.ok(Math.abs(y - level) < 0.6 * Math.abs(base - level), note);
          assert.ok(
            Math.abs(road - level) < 0.6 * Math.abs(base - level),
            note,
          );
          assert.ok(Math.abs(road - y) < 1.5, note);
          assert.equal(g.userData.reliefStatus, "ready");
          assert.ok(g.userData.reliefPages > 0);
          assert.ok(preload.length >= g.userData.reliefPages);
          assert.ok(
            !requests.some((f) => f.includes("roads/h1/")),
            "use the same ground packet for the whole trip",
          );
        },
        { sharedHeight: true },
      );
    },
  );
}

test("共通標高の切り替えで構造物脇の側道に隙間を作らない", async () => {
  const c = panel.find((c) => c.id === "coast-walk-rev");
  const metres = 580;
  await inspectCourse(
    { ...c, metres },
    async (ctx) => {
      const t = metres / ctx.length;
      await ctx.update(t);
      const { road, open } = shoreContact(ctx, t);
      assert.ok(road.length > 0);
      const gaps = open.filter((p) => p[5] > 0.65);
      assert.equal(gaps.length, 0, JSON.stringify(gaps.slice(0, 3)));
    },
    { sharedHeight: true },
  );
});

test("海側の路肩と地面の間に空間を増やさない", async () => {
  const { transect } = await import("../../scripts/roads/shore-profile.mjs");
  const c = panel.find((c) => c.id === "coast-walk-rev");
  await inspectCourse(
    { ...c, metres: 6780 },
    async (ctx) => {
      for (const m of [6780, 6805]) {
        await ctx.update(m / ctx.length);
        const r = transect(ctx, m);
        assert.ok(r);
        assert.ok(r.margin[4] <= 0.65, JSON.stringify(r.margin));
      }
    },
    { sharedHeight: true },
  );
});

test("坑口の外で急な切り下げを抑え、分岐の路面を支える", async () => {
  const { baseContact } = await import(
    "../../scripts/roads/branch-contact.mjs"
  );
  // Beyond the fitted tunnel the two terrain sources separate by ~42 m
  // in less than 200 m. Do not lower the soil beyond the road grade.
  const c = {
    id: "north-control",
    mode: "car",
    area: 0,
    metres: 1525,
    from: { lon: 128.0261492729187, lat: 26.599219379272096 },
    to: { lon: 128.01802217960358, lat: 26.6091192361817 },
  };
  await inspectCourse(
    c,
    async (ctx) => {
      const m = (1530 + ctx.length) / 2;
      await ctx.update(m / ctx.length);
      const t = c.metres / ctx.length;
      const { x, z } = ctx.at(t);
      const gap = 69 * (ctx.g.userData.deck(t) - ctx.height(x, z));
      assert.ok(Math.abs(gap) < 3, "路面と素地の差 " + gap);
      const arms = baseContact(ctx, m, 52);
      assert.ok(arms.length > 0);
      const peak = Math.max(...arms.map((p) => p.gap));
      assert.ok(peak <= 0.27, "側道の隙間 " + peak);
    },
    { sharedHeight: true, trackArms: true },
  );
});
