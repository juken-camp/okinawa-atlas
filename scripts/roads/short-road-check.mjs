// Public pins on the roads outside each mapped crossing, projected on the
// existing routing graph. © OpenStreetMap contributors (ODbL). The vertical
// comparison is internal consistency, not surveyed pavement elevation.
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { bridgeRoutes } from "./bridge-routes.mjs";
import { inspectCourse } from "./geometry.mjs";
import { plan, pathAt, coord } from "./courses.mjs";
import { closestPin } from "./walk-cap-clearance.mjs";
import { localSurfaces } from "./branch-contact.mjs";

const approaches = {
  64181932: [
    128.02162170410156, 26.695826224879948, 128.01227152347565,
    26.6776320891018,
  ],
  114362242: [
    127.93417632579803, 26.997602276331225, 127.9281359910965,
    26.998749430490506,
  ],
  123891237: [
    127.29255437850952, 26.177773123250713, 127.29352533817291,
    26.17354619007233,
  ],
  123891404: [
    127.28818237781525, 26.186837885574217, 127.28388011455536,
    26.19217628179702,
  ],
  164176885: [
    128.03239345550537, 26.641206339333053, 128.0332463979721,
    26.64652854144813,
  ],
  164326074: [
    127.99216032028198, 26.668644188324855, 127.99786806106567,
    26.666199356792905,
  ],
  165810265: [
    125.25380194187164, 24.925151550436727, 125.26678919792175,
    24.914798882505643,
  ],
  168599927: [
    125.27213215827942, 24.731045716806264, 125.25615692138672,
    24.721144601330526,
  ],
  170543818: [
    127.98894703388214, 26.386516431528907, 127.98753082752228,
    26.383493711402213,
  ],
  325806590: [
    125.2575945854187, 24.795023377311175, 125.22304236888885,
    24.805775635549523,
  ],
  416330687: [
    127.88131535053253, 26.64964023659816, 127.87171304225922,
    26.647990904892787,
  ],
  481271028: [
    127.95719504356384, 26.327705770531786, 127.95504927635193,
    26.337614589299335,
  ],
};
const fixed = (v) => +v.toFixed(4);
export function roadEnds(course, setbacks, approach = 52) {
  const trips = [];
  const [lon, lat, x, z] = approaches[course.way];
  const outer = {
    ...course,
    from: { ...course.from, lon, lat },
    to: { ...course.to, lon: x, lat: z },
  };
  const { route } = plan(outer),
    { at } = pathAt(route);
  const pin = (m) => ({
    ...coord(at(m / route.length)),
    name: course.region || course.from.name,
  });
  for (const side of ["from", "to"]) {
    const entry = side === "from";
    const sign = entry ? 1 : -1;
    const { m, gap } = closestPin(route, at, course[side]);
    assert.ok(
      gap <= 1.3 && (entry ? m : route.length - m) > Math.max(...setbacks) + 6,
      course.id + " " + side + " " + m + " " + gap,
    );

    for (const d of setbacks) {
      const tip = pin(m - sign * d),
        land = pin(Math.min(route.length, Math.max(0, m - sign * approach)));
      // Re-run the actual router, do not slice the mesh or polyline.
      const short = {
        ...course,
        metres: 6,
        from: entry ? land : tip,
        to: entry ? tip : land,
      };
      trips.push({ side, m, d, outer, short, at, ref: route.length, sign });
    }
  }
  return trips;
}

// Centre and both flanks of the approach, including the first three
// metres on the span. The reference polyline always runs from A to B.
export function roadJoin(ctx, { at, ref, side, m, d, sign }, reverse = false) {
  const atEnd = (side === "from") !== reverse;
  const y = ctx.g.userData.deck(+atEnd) * 69;
  const { p, branches, ground, details, base } = localSurfaces(
    ctx,
    atEnd ? ctx.length : 0,
    Math.max(45, d + 7),
  );
  const sample = (u) => at((m + sign * (u - d)) / ref);
  let missing = 0,
    loose = 0,
    step = 0,
    soil = 0,
    above = 0,
    n = 0;
  for (const h of [-1.6, 0, 1.6]) {
    let last = y;
    for (let j = 0; j <= Math.ceil((d + 3) * 8); j++) {
      const u = j / 8;
      const q = sample(u),
        axis = sample(u + 0.75)
          .sub(sample(u - 0.75))
          .normalize();
      const x = (q.x - p.x) * 69 + axis.z * h,
        z = (q.z - p.z) * 69 - axis.x * h;
      const road = branches(x, z);
      n++;
      if (!Number.isFinite(road)) {
        missing++;
        continue;
      }
      const earth = ground(x, z);
      if (earth > road + 0.005) soil++;
      if (base(x, z, road, earth) > 0.16) loose++;
      if (details?.(x, z) > road + 0.018) above++;
      step = Math.max(step, Math.abs(road - last));
      last = road;
    }
  }

  return { n, y, missing, loose, soil, above, step };
}

export function roadApproaches() {
  const list = process.env.COURSES ? process.env.COURSES.split(",") : null;
  return bridgeRoutes().filter(
    (c) =>
      !c.reverse &&
      c.mode === "car" &&
      approaches[c.way] &&
      (!list || list.includes(c.id)),
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const setbacks = (process.env.SETBACKS || "1.5,3.4,8.7,15.5")
    .split(",")
    .map(Number);
  const approach = Number(process.env.APPROACH ?? 52);
  assert.ok(Number.isFinite(approach) && approach > 6);
  assert.ok(
    setbacks.length &&
      setbacks.every((m) => m > 0 && m < 165 && m <= approach - 6),
  );
  const routes = roadApproaches();
  assert.ok(routes.length);

  const reverse = process.env.REVERSE_TRIP === "1";
  for (const course of routes) {
    const trips = roadEnds(course, setbacks, approach);
    for (const side of ["from", "to"]) {
      const shore = trips.filter((t) => t.side === side);
      const { outer, m, sign } = shore[0];
      const levels = [];
      await inspectCourse({ ...outer, metres: m }, async (ctx) => {
        for (const d of setbacks) {
          const f = (m - sign * d) / ctx.length;
          await ctx.update(f);
          levels.push(ctx.g.userData.deck(f) * 69);
        }
      });
      for (const [idx, trip] of shore.entries()) {
        const { d, short } = trip;
        const query = reverse
          ? { ...short, from: short.to, to: short.from }
          : short;
        await inspectCourse(query, async (ctx) => {
          const { n, y, missing, loose, soil, above, step } = roadJoin(
            ctx,
            trip,
            reverse,
          );
          console.log(
            JSON.stringify({
              id: course.id,
              side,
              m,
              d,
              n,
              y: fixed(y),
              through: fixed(levels[idx]),
              difference: fixed(y - levels[idx]),
              missing,
              loose,
              soil,
              above,
              step: fixed(step),
            }),
          );
          if (missing || loose || soil || step > 0.16) process.exitCode = 1;
        });
      }
    }
  }
}
