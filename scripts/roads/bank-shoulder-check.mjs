// Extra pavement on short approaches must not change the central road.
// The reference path is another routing query, not a surveyed boundary.
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { roadApproaches, roadEnds } from "./short-road-check.mjs";
import { inspectCourse } from "./geometry.mjs";
import { bearing } from "../../drive/roads/grades.ts";
import { localSurfaces } from "./branch-contact.mjs";

export function bankProbe(ctx, trip, reverse = false) {
  const { m, d, at, ref, sign, side } = trip;
  const { g, length } = ctx;
  const { position, roadWidth, vergeM } = g.attributes;
  const end = reverse ? 0 : position.count / 2 - 1;
  const joint = bearing(g, end);
  if (!joint?.setback) return null;
  const { p, branches, ground, details, route, visible } = localSurfaces(
    ctx,
    reverse ? 0 : length,
    60,
  );
  const sample = (u) => at((m + sign * (u - d)) / ref);
  const [w, l, r, P, Q] = joint.span.section;
  const half = roadWidth.getX(2 * end) / 2;
  let rows = 0,
    missing = 0,
    inner = 0,
    wide = 0,
    max = 0,
    maxInner = 0;
  // Count cross sections with at least one point >22 cm below
  // the same road centre. In the wider test use a fixed bridge
  // section, which can extend past a taper or a crossing road.
  for (let i = 0; i <= Math.floor(d * 4); i++) {
    const u = i / 4;
    const a = sample(u),
      axis = sample(u + 0.75)
        .sub(sample(u - 0.75))
        .normalize();
    const x0 = (a.x - p.x) * 69,
      z0 = (a.z - p.z) * 69;
    const y = branches(x0, z0);
    rows++;
    if (!Number.isFinite(y)) {
      missing++;
      continue;
    }
    let deep = 0,
      core = 0;
    for (const dir of [1, -1]) {
      const D = w / 2 + (dir * sign > 0 ? l + P / 2 : r + Q / 2);
      const verge =
        dir > 0 !== reverse ? vergeM.getY(2 * end) : vergeM.getX(2 * end);
      const limit = Math.min(D, half + verge) - 0.38;
      for (let h = w / 2 - 0.2; h <= D + 1e-6; h += 1 / 16) {
        const x = x0 + axis.z * dir * h,
          z = z0 - axis.x * dir * h;
        const top = Math.max(
          ground(x, z),
          branches(x, z) ?? -Infinity,
          route(x, z, visible) ?? -Infinity,
          details(x, z) ?? -Infinity,
        );
        deep = Math.max(deep, y - top);
        if (h <= limit) core = Math.max(core, y - top);
      }
    }
    if (core > 0.22) inner++;
    if (deep > 0.22) wide++;
    max = Math.max(max, deep);
    maxInner = Math.max(maxInner, core);
  }
  return {
    rows,
    missing,
    inner,
    wide,
    max: +max.toFixed(4),
    maxInner: +maxInner.toFixed(4),
  };
}
export function bankRoute({ side, short }, reverse = false) {
  return (side === "from") !== reverse
    ? short
    : { ...short, from: short.to, to: short.from };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const ds = (process.env.SETBACKS || "17.9,29").split(",").map(Number);
  assert.ok(ds.length && ds.every((d) => d > 0 && d < 45));
  const reverse = process.env.REVERSE_TRIP === "1";
  const entries = roadApproaches();
  assert.ok(entries.length);
  for (const course of entries) {
    for (const trip of roadEnds(course, ds)) {
      await inspectCourse(bankRoute(trip, reverse), async (ctx) => {
        await ctx.update(reverse ? 0.1 : 0.9);
        const probe = bankProbe(ctx, trip, reverse);
        console.log(
          JSON.stringify({
            id: course.id,
            side: trip.side,
            d: trip.d,
            reverse,
            probe,
          }),
        );
        if (!probe || probe.missing) process.exitCode = 1;
      });
    }
  }
}
