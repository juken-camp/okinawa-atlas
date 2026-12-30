import { test } from "node:test";
import assert from "node:assert/strict";
import { courses } from "../../scripts/roads/courses.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { capSamples } from "../../scripts/roads/walk-ends.mjs";
for (const [id, m, count] of [
  ["naha", 960.337, 162],
  ["shuri", 2009.96, 99],
  ["kume-school", 369.993, 36],
]) {
  test(
    id + " 路地の歩道を途切れさせず、舗装の末端から先にも着地できる",
    async () => {
      const c = courses.find((r) => r.id === id);
      await inspectCourse(
        c,
        async (ctx) => {
          await ctx.update(m / ctx.length);
          const hits = capSamples(ctx, m);
          assert.ok(hits.length >= count, "missing caps " + hits.length);
          for (const hit of hits) {
            const jump = hit.nearby[0];
            assert.ok(
              jump != null && jump <= 0.16 && jump >= -0.025,
              JSON.stringify(hit),
            );
          }
        },
        { trackArms: true },
      );
    },
  );
}
