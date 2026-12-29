import test from "node:test";
import assert from "node:assert/strict";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { shoreRoutes } from "../../scripts/roads/shore-routes.mjs";
import { waterFaces } from "../../scripts/roads/surface-water.mjs";

// Left turn of the camera at the harbour. The normal through the
// observer misses the triangular peak on the far side of the channel.
const m = 354.9950416465761;
const pose = {
  camera: [-1693.2628635632257, 0.19753794590979812, 178.18889770775965],
  euler: [-0.0550407629407955, -0.493770821507048, 0],
  buffer: [393, 852],
  fov: 83,
};
test("久米島の水路の対岸で、海側に高い面を残さない", async () => {
  const c = shoreRoutes().find((c) => c.id === "shore-kume-e-car");
  await inspectCourse({ ...c, metres: m }, async (ctx) => {
    await ctx.update(m / ctx.length);
    const result = waterFaces(ctx, m, pose);
    for (const group of [result.vertices, result.centres, result.strip]) {
      assert.ok(group.n > 300);
      assert.equal(group.high, 0, JSON.stringify(group));
    }
  });
});
