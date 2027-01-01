import assert from "node:assert/strict";
import { test } from "node:test";
import { bridgeRoutes } from "../../scripts/roads/bridge-routes.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { roadEnds, roadJoin } from "../../scripts/roads/short-road-check.mjs";
import { bearing } from "../../drive/roads/grades.ts";

const course = bridgeRoutes().find((c) => c.id === "bridge-sesoko-car");
// Reversing the pins sends the actual router through the dividing
// strip to reach the opposite one-way road. Past the crossing the
// same reversal starts in the near traffic stream, facing the median.
for (const trip of roadEnds(course, [31.8, 33, 34, 34.9, 35.5, 55], 128).filter(
  (t) => t.side === "from",
)) {
  const { short, d } = trip;
  const straight = d < 35.5;
  test(`瀬底本部側の逆ピン ${d} m ${straight ? "中央部を直進" : "手前の一方通行から合流"}`, async () => {
    await inspectCourse(
      { ...short, from: short.to, to: short.from },
      async (ctx) => {
        assert.ok(ctx.length > 1000);
        for (const f of [0.01, 0.86, 0.01]) {
          await ctx.update(f);
          if (f > 0.5) continue;
          const tip = bearing(ctx.g, 0);
          if (!straight) {
            assert.equal(tip, undefined);
            continue;
          }
          const row = roadJoin(ctx, trip, true);
          assert.ok(
            tip?.turn > tip?.setback &&
              row.step < 0.05 &&
              !row.loose &&
              !row.above &&
              !row.missing &&
              !row.soil,
            JSON.stringify(row),
          );
        }
      },
      { sharedHeight: d !== 33 },
    );
  });
}
