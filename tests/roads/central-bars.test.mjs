import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import {
  throughPairs,
  edgeClearance,
} from "../../scripts/roads/central-bars.mjs";

const cases = [...throughPairs()];
assert.equal(cases.length, 8);
for (const { c, key, start, stop } of cases) {
  test(c.id + " " + key + " 分離帯を白線に重ねず車道側を開ける", async () => {
    await inspectCourse(
      c,
      async (ctx) => {
        assert.ok(stop - start > (key === "henza" ? 275 : 95));
        await ctx.update(((start + stop) * 0.5) / ctx.length);
        const r = edgeClearance(ctx, start, stop);
        assert.ok(r.n > (key === "henza" ? 8500 : 2800));
        assert.equal(r.missing + r.above, 0, JSON.stringify(r));
      },
      { sharedHeight: c.mode === "walk" },
    );
  });
}
