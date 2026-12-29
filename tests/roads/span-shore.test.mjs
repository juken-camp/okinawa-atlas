import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { shoreRoutes } from "../../scripts/roads/shore-routes.mjs";
import { waterFaces } from "../../scripts/roads/surface-water.mjs";
import { shoreContact } from "../../scripts/roads/shore-contact.mjs";

test("阿嘉大橋の途中の節点を橋台扱いして海面を盛り上げない", async () => {
  const c = shoreRoutes().find((q) => q.id === "shore-tokashiki-car");
  await inspectCourse({ ...c, metres: 5 }, async (ctx) => {
    const t = 5 / ctx.length;
    await ctx.update(t);
    const water = waterFaces(ctx, 5, null, 80);
    for (const group of [water.vertices, water.strip, water.centres]) {
      assert.ok(group.n >= 300);
      assert.equal(group.high, 0, JSON.stringify(group));
    }
    const contact = shoreContact(ctx, t, 80);
    assert.deepEqual(contact.open.filter((p) => p[5] > 0.65), []);
  });
});
