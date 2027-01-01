import { test } from "node:test";
import assert from "node:assert/strict";
import {
  roadApproaches,
  roadEnds,
  roadJoin,
} from "../../scripts/roads/short-road-check.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { bearing } from "../../drive/roads/grades.ts";
import { levelAt } from "../../drive/roads/spans.ts";

for (const [key, side, d, limit] of [
  ["geruma", "to", 35.5, 63],
  ["kouri", "from", 41.5, 69],
  ["yagaji", "to", 41.5, 69],
  ["warumi", "to", 64, 92],
  ["aka", "from", 79, 109],
  ["ikema", "to", 118, 128],
]) {
  const c = roadApproaches().find((c) => c.id === "bridge-" + key + "-car");
  for (const reverse of [false, true])
    test(
      key +
        " " +
        side +
        " " +
        d +
        "m手前の曲線と路面支持 " +
        (reverse ? "復" : "往"),
      async () => {
        const t = roadEnds(c, [d], limit).find((t) => t.side === side);
        const { short } = t;
        const query = reverse
          ? { ...short, from: short.to, to: short.from }
          : short;
        await inspectCourse(
          query,
          async (ctx) => {
            const g = ctx.g;
            let prior;
            for (const f of [0.06, 0.94, 0.06]) {
              await ctx.update(f);
              const q = roadJoin(ctx, t, reverse);
              assert.ok(
                !q.soil && !q.loose && !q.missing && q.step <= 0.07,
                JSON.stringify(q),
              );
              const end =
                (side === "from") !== reverse
                  ? g.attributes.position.count / 2 - 1
                  : 0;
              const tip = bearing(g, end);
              assert.equal(tip?.span.way, c.way);
              assert.equal(g.userData.bridgeCount, 0);
              const rise = Math.abs(q.y - levelAt(tip.span, tip.m));
              assert.ok(rise <= tip.setback * 0.1101);
              if (key === "aka") assert.ok(rise > 5);
              if (prior !== undefined) assert.equal(q.y, prior);
              prior = q.y;
            }
          },
          { sharedHeight: reverse },
        );
      },
    );
}

test("縦断曲線は高さと勾配を同時に合わせ、過大な要求を安全に丸める", async () => {
  const { approachCurve } = await import("../../drive/roads/landings.ts");
  for (const d of [8.01, 23, 24, 42, 80, 165])
    for (const slope of [-0.06, 0.018, 0.045])
      for (const rise of [-24, -5, -0.1, 0, 0.2, 4, 24]) {
        const q = approachCurve(d, rise, slope);
        assert.ok(Math.abs(q.tangent) <= 0.11);
        assert.ok(q.run >= Math.min(24, d) && q.run <= d);
        const y = q.tangent * (d - q.run) + (slope + q.tangent) * q.run * 0.5;
        assert.ok(Math.abs(q.rise - y) < 1e-9);
        const p = approachCurve(d, q.rise, slope);
        assert.ok(Math.abs(q.tangent - p.tangent) < 1e-8);
        if (Math.abs(q.rise - rise) > 1e-8)
          assert.equal(q.run, Math.min(d, 24));
      }
});
