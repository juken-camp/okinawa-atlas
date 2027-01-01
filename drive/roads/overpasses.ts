import { activeSeat, keepOpening, skewSeats, underDeck } from "./skew-seat.ts";
import { MathUtils, type BufferGeometry } from "three";
import { liftApproaches } from "./flyover-grades.ts";
import { openWaterForks, waterIntervals } from "./water-crossing.ts";
import { shoreDistance } from "./foreshore.ts";
import { BRIDGE } from "../street-profile.ts";
import type { Station } from "./openings.ts";
import { otherEnd, type Graph, type Link, type Node } from "./network.ts";
import { soffits, shadeBelow, bridgeMouth, abutment } from "./viaduct.ts";
import type { Details } from "./details.ts";

type Height = (x: number, z: number) => number;
type Constraint = {
  m: number;
  level: number;
  sign: number;
  span: number;
  joint?: boolean;
  roof?: boolean;
};
type Restriction = Constraint & { e: Link; channel?: boolean };
type Crossing = Restriction & { index: number; x: number; z: number };
const { clamp, smoothstep, lerp } = MathUtils;
// Steep coastal slopes can sit 15–18 m below the clearance datum. Leave
// the grade enough run to reach them before tapering to the source DEM.
const tie = 222;
const tangent = (m: number) => (m < 12 ? (m * m) / 24 : m - 6);

// Only separate an actual crossing of two source ways. No inferred
// connection or turn, even at a matching screen position. Respect a
// mapped deck profile. A tunnel can constrain a surface road only
// when it is the fitted, travelled route and has real lining here.
function upper(e: Link) {
  if (!(e.bits & BRIDGE) || e.kind > 10) return false;
  // Isolated bridge bits without a layer or any approach are ambiguous.
  return (
    (e.detail?.layer ?? 0) > 0 || e.a.links.length > 1 || e.b.links.length > 1
  );
}

function crossings(
  graph: Graph,
  samples: Station[],
  geo: BufferGeometry,
  height: Height,
) {
  const route = new Map<Link, Station[]>();
  for (const s of samples) {
    if (!s.link) continue;
    if (s.link.kind > 10 && !geo.userData.boreFit?.[s.index]) continue;
    const group = route.get(s.link);
    if (group) group.push(s);
    else route.set(s.link, [s]);
  }
  const anchors: Crossing[] = [];
  const pos = geo.attributes.position;
  function assess(q: Link, row: Station[], e: Link, sign: number) {
    if (
      q === e ||
      e.kind > 10 ||
      e.structure ||
      q.a === e.a ||
      q.b === e.a ||
      q.a === e.b ||
      q.b === e.b
    )
      return;
    const dx = (e.a.x - q.a.x) * 69,
      dz = (e.a.z - q.a.z) * 69;
    const det = q.dx * e.dz - q.dz * e.dx;
    if (Math.abs(det) < 0.09) return;
    const u = (dx * e.dz - dz * e.dx) / det;
    const v = (dx * q.dz - dz * q.dx) / det;
    if (
      u < -0.0001 ||
      v < -0.0001 ||
      u > q.metres + 0.0001 ||
      v > e.metres + 0.0001
    )
      return;
    const x = q.a.x + (q.dx * u) / 69,
      z = q.a.z + (q.dz * u) / 69;
    let best = 0.05 ** 2,
      near: Station | undefined;
    for (const s of row) {
      const d = (s.x - x) ** 2 + (s.z - z) ** 2;
      if (d < best) {
        near = s;
        best = d;
      }
    }
    if (!near) return;
    const level = pos.getY(2 * near.index) * 69;
    const span = clamp(
      (near.width * 0.5 +
        4 +
        e.width * 0.5 * Math.abs(q.dx * e.dx + q.dz * e.dz)) /
        Math.abs(det) +
        2,
      9,
      62,
    );
    // A coarse ground cell can be lower than a reliable lining. Keep
    // the usual bridge clearance above the actual floor, away from the
    // entrance. Do not infer another crossing from near-parallel ways.
    const roof = q.kind > 10;
    if (roof) {
      const cover = height(x, z) * 69 - level;
      if (cover < -1 || span > 32) return;
      const fit = geo.userData.boreFit?.[near.index];
      for (let i = near.index - 7; i <= near.index + 7; i++)
        if (geo.userData.boreFit?.[i] !== fit || !geo.userData.under?.[i])
          return;
      // If only the plan matched, do not infer an elevated road
      // over a low datum. Allow the uphill surface to continue only
      // when the centre can carry it and one flank clips the lining.
      if (fit === 2) {
        if (cover >= 6.65) return;
      } else {
        if (fit !== 1 || cover < 6.65) return;
        const flank = (d: number) =>
          height(x + (e.dx * d) / 69, z + (e.dz * d) / 69) * 69 - level;
        const low = Math.min(
          flank(-Math.min(v, span)),
          flank(Math.min(e.metres - v, span)),
        );
        if (low < 0 || low >= 5.8) return;
      }
    }
    anchors.push({ e, m: v, level, sign, span, index: near.index, x, z, roof });
  }
  if (!Array.from(route.keys()).some((e) => upper(e) || e.kind > 10)) {
    let any = false;
    for (const e of graph.links.values())
      if (upper(e)) {
        any = true;
        break;
      }
    if (!any) return { anchors, route };
  }
  const candidates = new Set<Link>();
  for (const [q, row] of route) {
    const top = upper(q);
    if (!top && q.bits & BRIDGE) continue;
    candidates.clear();
    for (const s of row) graph.nearby(s, candidates);
    for (const e of candidates) {
      if (route.has(e)) continue;
      if (q.kind > 10) {
        if (!e.fill && !e.detail?.layer && !(e.bits & BRIDGE))
          assess(q, row, e, 1);
        continue;
      }
      const high = upper(e);
      if (!high && (!top || e.bits & BRIDGE)) continue;
      // Two tagged bridges can cross, but their order is unknown unless
      // both have explicit different levels.
      if (top && high && (e.detail?.layer == null || q.detail?.layer == null))
        continue;
      const a = q.detail?.layer || (top ? 1 : 0),
        b = e.detail?.layer || (high ? 1 : 0);
      if (top && a > b) assess(q, row, e, -1);
      if (high && b > a) assess(q, row, e, 1);
    }
  }
  return { anchors, route };
}

// Carry the height restriction along the other alignment, across short
// fragments, but never across the travelled road or onto a tagged tunnel.
// Distances are measured in metres of road, not Euclidean distance to
// the crossing. A narrow switchback can be close in plan.
function spread(
  seed: Restriction,
  route: Map<Link, Station[]>,
  limits: Map<Link, Constraint[]>,
  seatHeight?: Height,
) {
  const add = (e: Link, m: number) => {
    let group = limits.get(e);
    if (!group) limits.set(e, (group = []));
    group.push({
      m,
      level: seed.level,
      sign: seed.sign,
      span: seed.span,
      joint: seed.joint,
      roof: seed.roof,
    });
  };
  add(seed.e, seed.m);
  const visit = new Map<Node, number>([
    [seed.e.a, seed.m],
    [seed.e.b, seed.e.metres - seed.m],
  ]);
  const queue = [seed.e.a, seed.e.b];
  for (let step = 0; step < 128 && queue.length; step++) {
    let k = 0;
    for (let i = 1; i < queue.length; i++)
      if (visit.get(queue[i])! < visit.get(queue[k])!) k = i;
    const p = queue[k],
      d = visit.get(p)!;
    queue[k] = queue[queue.length - 1];
    queue.pop();
    if (d >= seed.span + (seed.roof ? 65 : tie)) break;
    // End the local clearance as soon as the incoming ramp has
    // merged into the uncut terrain, with an allowance for crossfall.
    // Do not grade a distant road winding back to the same abutment.
    if (
      seatHeight &&
      d > seed.span &&
      seed.sign * (69 * seatHeight(p.x, p.z) - seed.level) >
        7.65 - 0.106 * tangent(d - seed.span)
    )
      continue;
    for (const e of p.links) {
      if (e === seed.e || route.has(e) || e.kind > 10 || e.structure) continue;
      if (seed.sign < 0 && upper(e)) continue;
      if (seed.roof && (e.fill || e.detail?.layer || e.bits & BRIDGE)) continue;
      if (
        seed.channel &&
        (!upper(e) || e.fill || e.detail?.layer !== seed.e.detail?.layer)
      )
        continue;
      if (
        seed.joint &&
        (!continuing(seed.e, e) || limits.get(e)?.some((q) => q.sign < 0))
      )
        continue;
      const q = otherEnd(e, p);
      // Do not reflect the same crossing back along its incoming edge.
      // That phantom second crossing used to lift only one side of a
      // joint by a whole storey on long, fragmented bridge approaches.
      if ((visit.get(q) ?? Infinity) + e.metres <= d + 1e-5) continue;
      add(e, e.a === p ? -d : e.metres + d);
      if (d + e.metres < (visit.get(q) ?? Infinity)) {
        if (!visit.has(q)) queue.push(q);
        visit.set(q, d + e.metres);
      }
    }
  }
}

function continuing(a: Link, b: Link) {
  return (
    a.kind === b.kind &&
    Math.abs(a.dx * b.dx + a.dz * b.dz) > 0.91 &&
    (b.detail?.layer ?? 0) >= 0
  );
}

// A ramp and a through deck can share their last few metres before
// the graph node. Both decks already have evidence for a bridge. Do
// not pull a nearby street up to a viaduct, or connect parallel ways.
function meet(
  limits: Map<Link, Constraint[]>,
  route: Map<Link, Station[]>,
  samples: Station[],
  geo: BufferGeometry,
) {
  const tied = (p: Node) => p.links.some((q) => route.has(q) && upper(q));
  for (const [e, group] of [...limits]) {
    if (
      !upper(e) ||
      group.some((q) => q.sign < 0) ||
      (!tied(e.a) && !tied(e.b))
    )
      continue;
    const knots: Restriction[] = [];
    for (const s of samples) {
      if (
        !(s.bits & BRIDGE) ||
        s.span ||
        !s.link ||
        !continuing(e, s.link) ||
        (s.link.detail?.layer || 1) !== (e.detail?.layer || 1)
      )
        continue;
      const x = (s.x - e.a.x) * 69,
        z = (s.z - e.a.z) * 69;
      const m = x * e.dx + z * e.dz;
      if (
        m < -0.8 ||
        m > e.metres + 0.8 ||
        Math.abs(x * e.dz - z * e.dx) > (s.width + e.width) / 2 + 0.85
      )
        continue;
      const h = geo.attributes.position.getY(2 * s.index) * 69;
      knots.push({
        e,
        m: clamp(m, 0, e.metres),
        level: h - 6.65 - 0.018,
        span: 0,
        sign: 1,
        joint: true,
      });
    }
    if (!knots.length) continue;
    knots.sort((a, b) => a.m - b.m);
    const first = knots[0],
      last = knots[knots.length - 1];
    // Carry only the two end tangents beyond the shared surface.
    spread(first, route, limits);
    if (first !== last) spread(last, route, limits);
    let d = first.m;
    for (const mark of knots) {
      if (mark === last || mark.m < d + 6) continue;
      group.push({
        m: mark.m,
        level: mark.level,
        sign: 1,
        span: 0,
        joint: true,
      });
      d = mark.m;
    }
  }
}

export function overpasses(
  graph: Graph,
  samples: Station[],
  geo: BufferGeometry,
  height: Height,
) {
  const { anchors, route } = crossings(graph, samples, geo, height);
  geo.userData.gradeSeparation = anchors.length;
  if (samples.length > 1) {
    liftApproaches(geo, samples[1].m - samples[0].m, anchors, samples, height);
    for (const anchor of anchors)
      anchor.level = geo.attributes.position.getY(anchor.index * 2) * 69;
  }
  const seats = skewSeats(graph, geo);
  if (!anchors.length && !seats.length) return;
  const limits = new Map<Link, Constraint[]>();
  for (const seed of anchors) spread(seed, route, limits);
  // Unlike a free flyover, a surveyed deck has a fixed vertical
  // datum. Keep the same underpass when either road is the route,
  // or when the player stops short of the bearing.
  const below = new Set<Link>();
  let raisedEnds: Map<Link, { run: number; fill: boolean }> | undefined;
  for (const s of seats) {
    const mask = new Map<Link, Station[]>([[s.upper, []]]);
    const local = new Map<Link, Constraint[]>();
    spread(
      { e: s.lower, m: s.m, sign: -1, level: s.datum, span: s.half },
      mask,
      local,
      height,
    );
    for (const [e, qs] of local) {
      below.add(e);
      limits.set(e, [...(limits.get(e) ?? []), ...qs]);
    }
    keepOpening(route.get(s.upper), s);
    const fill = !route.has(s.upper) && !activeSeat(geo, s);
    (raisedEnds ??= new Map()).set(s.upper, {
      run: s.first ? s.run : -s.run,
      fill,
    });
    if (fill) {
      const u = s.upper;
      const first = s.first;
      const level =
        s.span.grade[s.end ? s.span.grade.length - 1 : 0][1] - 0.018;
      spread(
        {
          e: u,
          m: first ? 0 : u.metres,
          sign: 1,
          level: level - 6.65,
          span: 1,
        },
        route,
        limits,
        height,
      );
    }
  }
  // A divided viaduct can have separate decks for each direction and
  // ramps. Each adjacent bridge must cross the same lower source segment.
  // A coincident direction alone does not imply either a turn or a deck.
  for (const anchor of anchors) {
    if (anchor.sign >= 0) continue;
    const low = anchor.e;
    for (const [e, d] of graph.parallels(anchor, low.dx, low.dz, 42)) {
      if (
        !upper(e) ||
        route.has(e) ||
        e.structure ||
        (low.detail?.layer ?? 0) >= (e.detail?.layer || 1) ||
        anchor.m + d < 0.001 ||
        anchor.m + d > low.metres - 0.001
      )
        continue;
      const x = anchor.x + (low.dx * d) / 69,
        z = anchor.z + (low.dz * d) / 69;
      const m = ((x - e.a.x) * e.dx + (z - e.a.z) * e.dz) * 69;
      if (limits.get(e)?.some((p) => Math.abs(m - p.m) < 0.05)) continue;
      spread(
        {
          e,
          m,
          level: height(x, z) * 69 + 0.14,
          sign: 1,
          span: anchor.span,
        },
        route,
        limits,
      );
    }
  }
  meet(limits, route, samples, geo);
  // Keep a known viaduct above the sea after the last road crossing.
  // Use the same 6.69 m envelope as the driven bridge, at sea level.
  // Collect before spreading, so a propagated ramp cannot qualify a
  // different bridge, nor make this result depend on map page order.
  const shore = shoreDistance(geo.userData.deck);
  const offshore = new Set<Link>();
  if (shore) {
    const holds: Restriction[] = [];
    for (const [e, group] of limits) {
      if (
        !upper(e) ||
        route.has(e) ||
        group.some((q) => q.sign < 0) ||
        !group.some((q) => !q.joint)
      )
        continue;
      for (const range of waterIntervals(e, shore, height)) {
        offshore.add(e);
        holds.push({
          e,
          ...range,
          level: 6.69 - 6.65,
          sign: 1,
          joint: true,
          channel: true,
        });
      }
    }
    for (const hold of holds) spread(hold, route, limits);
  }
  const roofs = anchors.some((a) => a.roof)
    ? new Map<Link, Constraint[]>()
    : undefined;
  function grade(x: number, z: number, e: Link, base: number) {
    const group = limits.get(e);
    if (!group) return;
    const u = clamp(
      ((x - e.a.x) * e.dx + (z - e.a.z) * e.dz) * 69,
      0,
      e.metres,
    );
    // Continue both carriageways between actual intersections on a
    // long bridge. Across its width a single cross-section stays level.
    let out = base * 69;
    if (
      upper(e) &&
      e.metres > 64 &&
      group.some((q) => !q.joint && q.sign > 0 && q.m <= u) &&
      group.some((q) => !q.joint && q.sign > 0 && q.m >= u)
    ) {
      const c = height(e.a.x + (u * e.dx) / 69, e.a.z + (u * e.dz) / 69) * 69;
      out = Math.max(out, c + 6.69);
    }
    for (const q of group) {
      const d = Math.abs(q.m - u) - q.span;
      if (d >= tie) continue;
      const m = Math.max(0, d);
      // Ease into the model clearance. Use a shorter 12% tie-in for
      // the ground over a bore to avoid raising remote streets.
      const ramp = tangent(m);
      const offset = q.sign * (out - q.level);
      const rise =
        6.65 - ramp * (q.roof ? 0.12 : q.joint ? 0.078 : 0.106) - offset;
      if (rise > 0) {
        out += q.sign * rise * (1 - smoothstep(m, 154, tie));
        if (q.roof && !roofs!.has(e)) roofs!.set(e, group);
      }
    }
    // A long road can run on natural ground again beyond the crest.
    // Let its junctions use the normal grade solver there.
    if (out === base * 69 && group.every((q) => q.roof)) return;
    return out / 69;
  }
  if (below.size) underDeck(geo, samples, grade, below);
  // Only links actually raised during projection need the slab below.
  grade.roofs = roofs;
  // A clearance can be bracketed by two crossings on one link only.
  // At a shared bridge node the other pieces still need that same end
  // height. Compute these knots before changing any envelope, so the
  // outcome is independent of the order in which tiles were loaded.
  const knots: Restriction[] = [];
  const ends = new Set<Node>();
  for (const e of limits.keys()) {
    if (upper(e)) ends.add(e.a).add(e.b);
  }
  for (const p of ends) {
    const links = p.links.filter(
      (e) =>
        upper(e) &&
        !e.structure &&
        limits.has(e) &&
        !limits.get(e)!.some((q) => q.sign < 0),
    );
    if (links.length < 2 || p.links.some((e) => route.has(e))) continue;
    const base = height(p.x, p.z) + 0.00095;
    for (const e of links) {
      const y = grade(p.x, p.z, e, base)! * 69;
      let top = y;
      for (const q of links) {
        if (
          q === e ||
          !continuing(e, q) ||
          (q.detail?.layer || 1) !== (e.detail?.layer || 1)
        )
          continue;
        top = Math.max(top, grade(p.x, p.z, q, base)! * 69);
      }
      if (top - y > 0.03)
        knots.push({
          e,
          m: p === e.a ? 0 : e.metres,
          level: top - 6.65,
          span: 0,
          sign: 1,
          joint: true,
        });
    }
  }
  for (const knot of knots) spread(knot, route, limits);
  const cuts: number[] = [];
  const beams: Link[] = [],
    ramps: Link[] = [];
  const independent = (e: Link) =>
    !e.a.links.some((q) => route.has(q)) &&
    !e.b.links.some((q) => route.has(q));
  const openings = new Map<Link, Uint8Array>();
  for (const [e, group] of limits) {
    if (group.some((q) => q.sign < 0)) {
      const n = Math.ceil(e.metres / 3.4);
      for (let i = 0; i <= n; i++) {
        const x = lerp(e.a.x, e.b.x, i / n),
          z = lerp(e.a.z, e.b.z, i / n);
        const raw = height(x, z) + 0.00095,
          y = grade(x, z, e, raw)!;
        cuts.push(x, z, y, i ? e.width : 0);
      }
    } else if (upper(e)) {
      beams.push(e);
      openings.set(e, bridgeMouth(e, route, samples));
    } else if (group.some((q) => q.joint)) ramps.push(e);
  }
  openWaterForks(offshore, openings);
  function shade() {
    if (beams.length) shadeBelow(geo, samples, beams);
  }
  function structure(batch: Details) {
    for (const e of ramps)
      abutment(
        batch,
        graph,
        e,
        samples,
        height,
        (x, z) => grade(x, z, e, height(x, z) + 0.00095)! * 69,
      );
    for (const e of beams)
      soffits(
        batch,
        graph,
        e,
        samples,
        height,
        (x, z) => grade(x, z, e, height(x, z) + 0.00095)! * 69,
        openings.get(e)!,
      );
  }
  return { grade, cuts, structure, shade, independent, raisedEnds };
}
export type Levels = ReturnType<typeof overpasses>;
