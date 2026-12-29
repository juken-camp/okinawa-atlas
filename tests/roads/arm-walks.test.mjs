import test from "node:test";
import assert from "node:assert/strict";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { courses } from "../../scripts/roads/courses.mjs";
import { armWalks, junctionSites } from "../../scripts/roads/arm-walks.mjs";

for (const [id, m, bearings] of junctionSites) {
  test(
    id + " 交差点の先の歩道線を拾い、車道と建物の内側へは出さない",
    async () => {
      const course = courses.find((v) => v.id === id);
      await inspectCourse(
        { ...course, metres: m },
        (ctx) => {
          const { arms } = armWalks(ctx, m, bearings);
          for (const arm of arms) {
            const sides = arm.rows.flatMap((r) => [r.left, r.right]);
            assert.equal(
              sides.reduce((n, s) => n + s.conflicts, 0),
              0,
            );
            if (id === "itoman" && Math.abs(arm.heading - 254) < 1) {
              // The line swings outward near the node and then turns
              // sharply back. Keep both paths through the return.
              const flare = arm.rows.filter((r) => r.d <= 20);
              assert.equal(flare.length, 4);
              for (const r of flare) {
                for (const side of [r.left, r.right]) {
                  assert.ok(side.walk > 0);
                  assert.ok(side.marks.every((m) => m.exposed));
                }
              }
            }
            const stable = arm.rows
              .filter((r) => r.d >= 20)
              .flatMap((r) => [r.left, r.right])
              .flatMap((s) => s.marks)
              .filter((v) => v.wallGap == null || v.wallGap > 0.4);
            if (stable.length) {
              const supported = stable.filter((v) => v.exposed);
              assert.equal(
                supported.length,
                stable.length,
                JSON.stringify([arm.heading, stable]),
              );
            } else assert.ok(sides.every((s) => s.walk === 0));
            for (const s of sides)
              if (s.walk && s.wall != null)
                assert.ok(s.edge <= s.wall + 0.03, JSON.stringify(s));
          }
        },
        { trackArms: true },
      );
    },
  );
}

import { runModel, segment } from "../../scripts/roads/model.mjs";
import { BRIDGE, NO_WALK, UNPAVED } from "../../drive/street-profile.ts";
import { edgeSafety } from "../../scripts/roads/walk-safety.mjs";

const q = (m) => Math.round((m * 256) / 69);
function trace(x, code = 82, z = 2, end = 40) {
  return [code, 8192 + q(x), q(z), 0, q(end) - q(z)];
}
async function sideFixture({
  paths = [trace(5)],
  extra = [],
  tags = 64,
  reverse = false,
  walls = [],
} = {}) {
  return runModel({
    rows: [
      segment(6, -45, 0, 0, 0, 64),
      segment(6, 0, 0, 45, 0, 64),
      reverse ? segment(6, 0, 45, 0, 0, tags) : segment(6, 0, 0, 0, 45, tags),
      ...extra,
    ],
    sides: (id) => (id === "14017-6946" ? paths : []),
    houseWalls: walls,
    inspect: ({ g, scene }) => {
      const a = g.userData.branchWalks;
      const {
        index,
        attributes: { uv, position },
      } = scene.getObjectByName("road-details").geometry;
      const marks = [];
      for (let k = a?.from ?? 0; k < a?.to; k++) {
        const i = index.getX(k);
        if (uv.getY(i) > 15.5)
          marks.push([position.getX(i), position.getZ(i), uv.getY(i)]);
      }
      return { runs: a?.runs ?? 0, marks };
    },
  });
}
test("脇道の向きにかかわらず記録側だけに舗装し、素材指定を引き継ぐ", async () => {
  for (const reverse of [true, false])
    for (const [code, band] of [
      [82, 24],
      [83, 32],
      [84, 40],
      [85, 24],
    ]) {
      const { runs, marks } = await sideFixture({
        paths: [trace(5, code)],
        reverse,
      });
      assert.equal(runs, 1);
      assert.ok(marks.length > 0);
      assert.ok(
        marks.every(
          ([x, z, v]) => x > 3 && x < 6.5 && z > 3 && v >= band && v < band + 8,
        ),
        JSON.stringify(marks.slice(0, 4)),
      );
    }
});
test("脇道の別層、短い線、重複、通行制限、側道や建物をまたぐ候補を退ける", async () => {
  for (const fixture of [
    { paths: [] },
    { paths: [trace(5, 82, 10, 11)] },
    { paths: [trace(5, 98)] },
    { paths: [trace(5), trace(6)] },
    { tags: 64 | BRIDGE },
    { tags: 64 | NO_WALK },
    { tags: 64 | UNPAVED },
    { extra: [segment(4, 4.5, 0, 4.5, 44)] },
    { walls: [64 + 4.9 / 69, 64, 64 + 4.9 / 69, 64 + 43 / 69] },
  ])
    assert.equal((await sideFixture(fixture)).runs, 0, JSON.stringify(fixture));
});
test("名護と久米島では歩行中の路面を脇道の歩道で二重に覆わない", async () => {
  for (const [id, t] of [
    ["nago", 0.28],
    ["kume-school", 0.75],
    ["shuri", 0],
  ]) {
    await inspectCourse(
      courses.find((c) => c.id === id),
      async (ctx) => {
        await ctx.update(t);
        const report = edgeSafety(ctx, t * ctx.length);
        for (const k of [
          "road",
          "active",
          "verge",
          "walk",
          "unsupported",
          "ground",
        ])
          assert.equal(report[k] ?? 0, 0, JSON.stringify([id, k, report]));
      },
      { trackArms: true },
    );
  }
});
