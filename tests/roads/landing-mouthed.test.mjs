import assert from "node:assert/strict";
import { test } from "node:test";
import { bridgeRoutes } from "../../scripts/roads/bridge-routes.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { roadEnds, roadJoin } from "../../scripts/roads/short-road-check.mjs";

const route = bridgeRoutes().find((c) => c.id === "bridge-sesoko-car");
for (const trip of roadEnds(route, [73, 95, 110, 118], 128).filter(
  (t) => t.side === "to",
))
  for (const reverse of [false, true])
    test(`瀬底島側 ${trip.d} mの取付で枝道と地面が本道を覆わない ${reverse ? "復" : "往"}`, async () => {
      const { short } = trip;
      const query = reverse
        ? { ...short, from: short.to, to: short.from }
        : short;
      await inspectCourse(
        query,
        async (ctx) => {
          for (const f of [0.12, 0.9, 0.12]) {
            await ctx.update(f);
            const row = roadJoin(ctx, trip, reverse);
            const { missing, loose, soil, step, above } = row;
            assert.ok(
              !missing && !loose && !soil && !above && step < 0.07,
              JSON.stringify(row),
            );
            assert.equal(ctx.g.userData.bridgeCount, 0);
          }
        },
        { sharedHeight: reverse },
      );
    });
