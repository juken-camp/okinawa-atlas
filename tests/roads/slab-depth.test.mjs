import { test } from "node:test";
import assert from "node:assert/strict";
import { gradeRoutes } from "../../scripts/roads/grade-routes.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { slabDepth } from "../../scripts/roads/slab-depth.mjs";

// Fixed 393 x 852 WebGL views from capture.mjs, not part of the runtime.
// Sample the actual through lanes where their supporting slabs are visible.
for (const [id, m, camera, euler, minimum, red] of [
  [
    "deck-slope-base-car",
    133,
    [-390.52083296360075, 0.6391309133032683, 419.27745018552235],
    [-0.25825221981103874, 1.6373825219965756, 0],
    80000,
    10000,
  ],
  [
    "deck-town-base-walk",
    113,
    [-389.88685525675373, 0.635704083102123, 330.23605773216633],
    [-0.12246105741734144, 4.0750484199815435, 0],
    8000,
    2200,
  ],
]) {
  test(id + " 奥の高架の舗装が床版の裏に消えない", async () => {
    const c = gradeRoutes().find((q) => q.id === id);
    const pose = { buffer: [393, 852], camera, euler, fov: 83 };
    await inspectCourse({ ...c, metres: m }, async (ctx) => {
      await ctx.update(m / ctx.length);
      const before = slabDepth(ctx, pose, 1);
      const now = slabDepth(ctx, pose);
      assert.ok(now.samples > minimum, JSON.stringify(now));
      assert.equal(now.samples, before.samples);
      assert.ok(before.hidden > red, JSON.stringify(before));
      assert.equal(now.hidden, 0, JSON.stringify(now));
    });
  });
}
