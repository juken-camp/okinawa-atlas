import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { courses } from "../../scripts/roads/courses.mjs";
import { throughRoutes } from "../../scripts/roads/tunnel-routes.mjs";
import { shoreRoutes } from "../../scripts/roads/shore-routes.mjs";
import { armOverlap } from "../../scripts/roads/arm-overlap.mjs";
const list = [...courses, ...throughRoutes(), ...shoreRoutes()];
for (const [id, m, x, z, count] of [
  ["route58", 510, -298.125, 199.8671875, 791],
  ["shuri", 2465, -388.046875, 346.5625, 434],
  ["coast-walk-rev", 5782.804, 383.859375, -595.9375, 122],
  ["coast-walk-rev", 0, 331.078125, -543.171875, 243],
  ["shore-central-car", 1190, -325.2421875, 122.859375, 281],
  ["shore-uruma-walk", 595, -34.3125, 148.359375, 155],
  ["shore-motobu-walk", 170, 19.984375, -353, 147],
  ["shore-north-car", 2210, 211.46875, -391.890625, 154],
])
  test(
    id + " " + m + " m 接続した舗装の両側の高さ、経路端と短い側道も検査",
    async () => {
      const c = list.find((q) => q.id === id);
      await inspectCourse(
        { ...c, metres: m },
        async (ctx) => {
          const poses = [];
          for (const station of [m, Math.min(ctx.length, m + 130), m]) {
            await ctx.update(station / ctx.length);
            if (station !== m) continue;
            const rows = armOverlap(ctx, m);
            const sample = rows.find((r) => r.x === x && r.z === z);
            assert.ok(sample, "missing projected junction");
            assert.equal(sample.count, count);
            for (const r of rows) assert.equal(r.over, 0, JSON.stringify(r));
            poses.push(sample);
          }
          assert.deepEqual(poses[0], poses[1]);
        },
        { trackArms: true },
      );
    },
  );

import { armLevels } from "../../scripts/roads/arm-levels.mjs";
import { baseContact } from "../../scripts/roads/branch-contact.mjs";

for (const [id, m, x, z, group] of [
  ["route58", 511, -298.140625, 199.5625, "pinned"],
  ["coast-walk-rev", 1, 331.0234375, -543.3359375, "pinned"],
  ["shore-central-car", 1106, -325.1953125, 122.109375, "free"],
  ["shuri", 2381, -389.90625, 347.53125, "structure"],
  ["shore-kume-e-car", 341, -1692.921875, 178.2421875, "structure"],
  ["shore-north-car", 86, 229.0078125, -372.9921875, "structure"],
])
  test(
    id + " " + m + " m 隣の継ぎ目と橋の地上端、二股の中央にも段差を移さない",
    async () => {
      await inspectCourse(
        { ...list.find((q) => q.id === id), metres: m },
        async (ctx) => {
          await ctx.update(m / ctx.length);
          const joint = armLevels(ctx, m).find((r) => r.x === x && r.z === z);
          assert.ok(joint);
          assert.equal(joint.group, group);
          assert.equal(joint.a.length, 2);
          assert.ok(
            joint.gap !== null &&
              joint.gap < (group === "structure" ? 0.002 : 0.15),
            JSON.stringify(joint),
          );
          if (group !== "structure") return;
          const g = ctx.scene.children.find(
            (o) => o.geometry?.attributes.carriage,
          ).geometry;
          const start = g.userData.gradingInput.positions;
          for (const { e, first, last } of g.userData.arms) {
            if (!(e.bits & 1)) continue;
            for (let k = first; k < last; k++) {
              const j = g.index.getX(k);
              assert.equal(
                g.attributes.position.getY(j),
                Math.fround(start[j * 3 + 1]),
              );
            }
          }
        },
        { trackArms: true },
      );
    },
  );

for (const [id, m] of [
  ["shuri", 1050],
  ["shore-kume-e-car", 350],
])
  test(
    id + " " + m + " m 橋の取り付けと切土上の平らな舗装を支える",
    async () => {
      await inspectCourse(
        { ...list.find((q) => q.id === id), metres: m },
        async (ctx) => {
          await ctx.update(m / ctx.length);
          const rows = baseContact(ctx, m).filter((p) => p.h - p.soil > 0.27);
          assert.ok(rows.length >= 6);
          assert.deepEqual(
            rows.filter((p) => p.gap > 0.27),
            [],
          );
        },
        { trackArms: true },
      );
    },
  );
