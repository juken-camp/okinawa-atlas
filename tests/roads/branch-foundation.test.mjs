import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { throughRoutes } from "../../scripts/roads/tunnel-routes.mjs";
import { landDepth } from "../../scripts/roads/land-depth.mjs";
import { baseContact } from "../../scripts/roads/branch-contact.mjs";

test("a descending side street still meets its footing where the hill was cut from above", async () => {
  const c = throughRoutes().find((r) => r.id === "coast-walk-rev");
  const m = 5782.804;
  await inspectCourse(
    { ...c, metres: m },
    async (ctx) => {
      await ctx.update(m / ctx.length);
      const samples = baseContact(ctx, m).filter(
        (row) => row.group === "other",
      );
      assert.ok(samples.length >= 45);
      const cut = samples.filter((row) => row.h - row.soil > 0.27);
      assert.ok(cut.length > 20);
      const holes = cut.filter((row) => row.gap > 0.27);
      assert.equal(holes.length, 0, JSON.stringify(holes.slice(0, 2)));
      const { underside } = landDepth(
        ctx,
        {
          buffer: [393, 852],
          metres: m,
          fov: 83,
          euler: [-0.2378897548897552, -2.262315995893154, 0],
          camera: [383.3611079208812, 0.4574791187524787, -596.4725719059221],
        },
        true,
      );
      assert.ok(underside.samples > 100000);
      assert.equal(underside.open, 0, JSON.stringify(underside));
    },
    { trackArms: true },
  );
});

test("a bridge abutment ends on land, with no ground skirt inside a tagged span", async () => {
  const c = throughRoutes().find((r) => r.id === "coast-walk-rev");
  await inspectCourse(
    { ...c, metres: 3550 },
    async (ctx) => {
      let shared = 0,
        deckFaces = 0;
      for (const m of [3550, 12050]) {
        await ctx.update(m / ctx.length);
        const g = ctx.scene.children.find(
          (o) => o.geometry?.attributes?.carriage,
        )?.geometry;
        const starts = new Set(
          g.userData.groundFaces.map((i) => (i < 0 ? ~i : i)),
        );
        shared += g.userData.groundFaces.filter((i) => i < 0).length;
        for (const { e, first, last } of g.userData.arms) {
          if (!e.structure && !e.detail?.layer && !(e.bits & 1)) continue;
          for (let k = first; k < last; k += 3) {
            assert.ok(!starts.has(k));
            deckFaces++;
          }
        }
        const samples = baseContact(ctx, m).filter(
          (row) => row.group === "other",
        );
        assert.ok(samples.length >= 8);
        assert.deepEqual(
          samples.filter((row) => row.gap > 0.27),
          [],
        );
      }
      assert.ok(shared > 0 && deckFaces > 0);
    },
    { trackArms: true },
  );
});
