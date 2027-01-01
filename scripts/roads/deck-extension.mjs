// Re-route to a point on a mapped bridge. Probe the continuation that the
// user can see beyond the end of the visible trip ribbon.
import { causewayRoutes } from "./bridge-routes.mjs";
import { closestPin } from "./walk-cap-clearance.mjs";
import { plan, coord, pathAt } from "./courses.mjs";
import { pathToFileURL } from "node:url";
import { roadApproaches, roadEnds } from "./short-road-check.mjs";
import { inspectCourse } from "./geometry.mjs";
import { localSurfaces } from "./branch-contact.mjs";
// Interpolate the same branch attributes the paint shader receives
// on the two stripe centres, 12.5/25/37.5 cm past the last section.
// This is registration to the actual ribbon, not to field markings.
function edgePaint(g, end, p, batch, branches, details) {
  const { carriage, markings } = batch.attributes;
  const { position: pos, roadWidth, paving, streetInfo } = g.attributes;
  const i = end ? pos.count - 2 : 0;
  const half = roadWidth.getX(i) * 0.5;
  if (streetInfo.getX(i) !== 2 || paving.getZ(i) % 4 === 1) return;
  const dx = pos.getX(i + 1) - pos.getX(i),
    dz = pos.getZ(i + 1) - pos.getZ(i);
  const len = Math.hypot(dx, dz);
  const nx = dx / len,
    nz = dz / len,
    go = end ? 1 : -1;
  const cx = ((pos.getX(i + 1) + pos.getX(i)) * 0.5 - p.x) * 69,
    cz = ((pos.getZ(i + 1) + pos.getZ(i)) * 0.5 - p.z) * 69;
  let n = 0,
    missing = 0,
    unmarked = 0,
    bad = 0,
    close = 0,
    worst = 0;
  for (const h of [-half, half])
    for (let k = 1; k <= 3; k++) {
      const u = (go * k) / 8;
      const x = cx + nx * h - nz * u,
        z = cz + nz * h + nx * u;
      n++;
      let delta = Infinity;
      const y = branches(x, z, (a, b, c, f, t, w) => {
        const value = (j) =>
          carriage.getComponent(a, j) * f +
          carriage.getComponent(b, j) * t +
          carriage.getComponent(c, j) * w;
        if (
          markings.getX(c) === 2 &&
          markings.getW(c) % 4 !== 1 &&
          value(3) > 0.14
        ) {
          const inset = markings.getW(c) >= 8 ? 0 : 0.34;
          delta = Math.min(
            delta,
            Math.abs(Math.abs(value(0)) - value(2) + inset),
          );
        }
        return true;
      });
      if (!Number.isFinite(y)) {
        missing++;
        continue;
      }
      if (!Number.isFinite(delta)) {
        unmarked++;
        continue;
      }
      if (delta > 0.075) bad++;
      worst = Math.max(worst, delta);
      if (details?.(x, z) >= y - 0.004) close++;
    }
  return { n, missing, unmarked, bad, close, worst: +worst.toFixed(4) };
}

export function beyondTip(ctx, t, reverse = false, reach = 96) {
  const { at, ref, m, d, side, sign } = t;
  const end = (side === "from") !== reverse;
  const { g, length } = ctx;
  const { p, ground, branches, details, base, batch } = localSurfaces(
    ctx,
    end ? length : 0,
    reach + 10,
  );
  const sample = (u) => at((m + sign * (u - d)) / ref);
  let missing = 0,
    loose = 0,
    earth = 0,
    above = 0,
    n = 0,
    step = 0,
    peak = 0,
    first = Infinity,
    deck = 0,
    open = 0;
  for (const h of [-1.5, 0, 1.5]) {
    let last;
    for (let k = 1; k <= reach * 8; k++) {
      const u = k / 8,
        q = sample(u),
        axis = sample(u + 0.75)
          .sub(sample(u - 0.75))
          .normalize();
      const x = (q.x - p.x) * 69 + axis.z * h,
        z = (q.z - p.z) * 69 - axis.x * h;
      n++;
      const y = branches(x, z);
      if (!Number.isFinite(y)) {
        missing++;
        continue;
      }
      const soil = ground(x, z),
        gap = base(x, z, y, soil),
        v = details?.(x, z);
      if (soil > y + 0.005) earth++;
      if (last === undefined)
        step = Math.max(step, Math.abs(g.userData.deck(+end) * 69 - y));
      if (last !== undefined) peak = Math.max(peak, Math.abs(y - last));
      last = y;
      if (v > y + 0.018) above++;
      if (gap > 0.16) {
        loose++;
        first = Math.min(first, u);
        if (!Number.isFinite(v)) open++;
      } else if (y - soil > 0.16) deck++;
    }
  }
  return {
    n,
    active: g.userData.bridgeCount,
    missing,
    earth,
    loose,
    open,
    deck,
    above,
    step: +step.toFixed(4),
    peak: +peak.toFixed(3),
    first,
    stripe: edgePaint(g, end, p, batch, branches, details),
  };
}
// Fixed pins at the two A1 and A2 bearings, transcribed from the
// lane graph (© OpenStreetMap contributors, ODbL). Re-run the router
// independently for each direction; never reverse a one-way lane.
export function* pairedEnds() {
  for (const c of causewayRoutes()) {
    const { route } = plan(c),
      { at } = pathAt(route);
    const pin = (m) => ({ ...coord(at(m / route.length)), name: c.from.name });
    for (const [key, e, w, reach] of [
      [
        "henza",
        [
          [-10070, 20712],
          [-9548, 20714],
        ],
        [
          [-9548, 20731],
          [-10070, 20730],
        ],
        96,
      ],
      [
        "yoake",
        [
          [-5484, 19891],
          [-5343, 19771],
        ],
        [
          [-5331, 19785],
          [-5472, 19905],
        ],
        53,
      ],
    ]) {
      for (const side of ["from", "to"]) {
        const enter = side === "from",
          sign = enter ? 1 : -1;
        const [x, z] = (c.reverse ? w : e)[+!enter];
        const { gap, m } = closestPin(
          route,
          at,
          coord({ x: x / 128, z: z / 128 }),
        );
        for (const d of [-10, -35]) {
          const tip = pin(m - sign * d),
            land = pin(m - sign * 35);
          const short = {
            ...c,
            metres: 6,
            from: enter ? land : tip,
            to: enter ? tip : land,
          };
          const t = { at, ref: route.length, d, m, sign, side };
          yield { ...t, key, short, gap, reach };
        }
      }
    }
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const walk = process.env.WALK_TIPS === "1";
  if (!walk && !process.env.COURSES)
    for (const t of pairedEnds()) {
      const { short, side, reach, key, d, gap } = t;
      await inspectCourse(short, async (ctx) => {
        await ctx.update(+(side === "from"));
        const q = beyondTip(ctx, t, false, reach);
        console.log(
          JSON.stringify({ id: short.id + "-" + key, side, d: -d, gap, ...q }),
        );
      });
    }
  for (const c of roadApproaches())
    for (const t of roadEnds(c, [-5, -28, -63], 24)) {
      for (const reverse of [false, true]) {
        const { short } = t;
        const q = reverse
          ? { ...short, from: short.to, to: short.from }
          : short;
        await inspectCourse(walk ? { ...q, mode: "walk" } : q, async (ctx) => {
          await ctx.update((t.side === "from") !== reverse ? 1 : 0);
          const result = beyondTip(ctx, t, reverse);
          console.log(
            JSON.stringify({
              id: walk ? c.id.replace(/-car$/, "-walk") : c.id,
              side: t.side,
              d: -t.d,
              reverse,
              ...result,
            }),
          );
        });
      }
    }
}
