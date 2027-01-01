import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { bridgeRoutes } from "./bridge-routes.mjs";
import { inspectCourse } from "./geometry.mjs";
import { roadEnds, roadJoin } from "./short-road-check.mjs";
import { plan, pathAt, coord } from "./courses.mjs";
import { closestPin } from "./walk-cap-clearance.mjs";

// A legal trip leaving the bridge follows the other arm of the
// one-way road. Reversing the same pins sends the router on a detour.
// Public road node, © OpenStreetMap contributors (ODbL).

export function depart(c, setbacks) {
  const outer = {
    ...c,
    from: { ...c.to },
    to: { ...c.from, ...coord({ x: -16467 / 128, z: -45946 / 128 }) },
  };
  const { route } = plan(outer),
    { at } = pathAt(route);
  const { m, gap } = closestPin(route, at, c.from);
  assert.ok(gap < 0.5 && route.length - m > 128);
  const pin = (offset) => ({
    ...coord(at((m + offset) / route.length)),
    name: c.from.name,
  });
  return setbacks.map((d) => ({
    side: "to",
    d,
    m,
    outer,
    at,
    ref: route.length,
    sign: -1,
    short: { ...c, from: pin(d), to: pin(128), metres: 6 },
  }));
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const route = bridgeRoutes().find((c) => c.id === "bridge-sesoko-car");
  const distances = [
    31.8, 32.5, 33, 33.75, 34, 34.5, 34.9, 35.5, 37.5, 39, 43, 55, 70, 92,
  ];
  const toward = roadEnds(route, distances, 128).filter(
    (t) => t.side === "from",
  );
  const outbound = depart(route, distances);
  for (const [direction, trips] of [
    ["toward", toward],
    ["north", outbound],
    ["swapped", toward],
  ]) {
    const reverse = direction === "swapped";
    for (const t of trips) {
      const { short, d } = t;
      const q = reverse ? { ...short, from: short.to, to: short.from } : short;
      await inspectCourse(q, async (ctx) => {
        const end = (t.side === "from") !== reverse;
        await ctx.update(end ? 0.98 : 0.02);
        const result = roadJoin(ctx, t, reverse);
        console.log(
          JSON.stringify({
            direction,
            d,
            length: +ctx.length.toFixed(2),
            ...result,
          }),
        );
      });
    }
  }
}
