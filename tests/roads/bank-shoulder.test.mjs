import assert from "node:assert/strict";
import { test } from "node:test";
import {
  roadApproaches,
  roadEnds,
  roadJoin,
} from "../../scripts/roads/short-road-check.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { localSurfaces } from "../../scripts/roads/branch-contact.mjs";
import {
  bankProbe,
  bankRoute,
} from "../../scripts/roads/bank-shoulder-check.mjs";

function approaches(id) {
  const c = roadApproaches().find((c) => c.id === "bridge-" + id + "-car");
  assert.ok(c);
  return roadEnds(c, [29]);
}
for (const [id, reverse] of [
  ["warumi", false],
  ["noho", true],
  ["irabu", false],
  ["kouri", true],
]) {
  for (const trip of approaches(id))
    test(
      id +
        " " +
        trip.side +
        ": a short bank carries both shoulders without moving the travel lanes",
      async () => {
        await inspectCourse(bankRoute(trip, reverse), async (ctx) => {
          await ctx.update(reverse ? 0.1 : 0.9);
          assert.equal(ctx.g.userData.bridgeCount, 0);
          const edge = bankProbe(ctx, trip, reverse);
          assert.ok(edge);
          assert.equal(edge.rows, 117);
          assert.equal(edge.missing, 0);
          assert.equal(edge.inner, 0, JSON.stringify(edge));
          const along = roadJoin(ctx, trip, (trip.side !== "from") !== reverse);
          assert.equal(along.missing + along.loose + along.soil, 0);
          assert.ok(along.step < 0.07, JSON.stringify(along));
        });
      },
    );
}

test("Aka: leave the lower road clear of added shoulders near the bearing", async () => {
  const trip = approaches("aka").find((t) => t.side === "to");
  await inspectCourse(bankRoute(trip), async (ctx) => {
    await ctx.update(0.9);
    const { batch } = localSurfaces(ctx, ctx.length, 60);
    const margins = batch.userData.bankArms;
    assert.ok(margins?.length);
    const clear = margins.filter((m) => m.side === 1);
    assert.ok(clear.length);
    for (const m of clear) assert.ok(m.rows.every((r) => r.d > 6));
    assert.ok(margins.some((m) => m.side === -1 && m.rows[0].d < 0.15));
  });
});
