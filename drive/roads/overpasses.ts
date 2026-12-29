import { MathUtils, type BufferGeometry } from "three";
import { liftApproaches } from "./flyover-grades.ts";
import { BRIDGE } from "../street-profile.ts";
import type { Station } from "./openings.ts";
import { otherEnd, type Graph, type Link, type Node } from "./network.ts";
import { soffits, shadeBelow, bridgeMouth } from "./viaduct.ts";
import type { Details } from "./details.ts";

type Height = (x: number, z: number) => number;
type Constraint = { m: number; level: number; sign: number; span: number };
type Crossing = { e: Link; index: number; x: number; z: number } & Constraint;
const { clamp, smoothstep, lerp } = MathUtils;
const tie = 124;

// Only separate an actual crossing of two source ways. No inferred
// connection or turn, even at a matching screen position. Respect a
// mapped deck profile and exclude tunnel ways drawn by their own system.
function upper(e: Link) {
  if (!(e.bits & BRIDGE) || e.kind > 10) return false;
  // Isolated bridge bits without a layer or any approach are ambiguous.
  return (
    (e.detail?.layer ?? 0) > 0 || e.a.links.length > 1 || e.b.links.length > 1
  );
}

function crossings(graph: Graph, samples: Station[], geo: BufferGeometry) {
  const route = new Map<Link, Station[]>();
  for (const s of samples) {
    if (!s.link || s.link.kind > 10) continue;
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
    anchors.push({ e, m: v, level, sign, span, index: near.index, x, z });
  }
  if (!Array.from(route.keys()).some(upper)) {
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
  seed: Crossing,
  route: Map<Link, Station[]>,
  limits: Map<Link, Constraint[]>,
) {
  const add = (e: Link, m: number) => {
    let group = limits.get(e);
    if (!group) limits.set(e, (group = []));
    group.push({ m, level: seed.level, sign: seed.sign, span: seed.span });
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
    if (d >= seed.span + tie) break;
    for (const e of p.links) {
      if (e === seed.e || route.has(e) || e.kind > 10 || e.structure) continue;
      if (seed.sign < 0 && upper(e)) continue;
      const q = otherEnd(e, p);
      add(e, e.a === p ? -d : e.metres + d);
      if (d + e.metres < (visit.get(q) ?? Infinity)) {
        if (!visit.has(q)) queue.push(q);
        visit.set(q, d + e.metres);
      }
    }
  }
}

export function overpasses(
  graph: Graph,
  samples: Station[],
  geo: BufferGeometry,
  height: Height,
) {
  const { anchors, route } = crossings(graph, samples, geo);
  geo.userData.gradeSeparation = anchors.length;
  if (samples.length > 1) {
    liftApproaches(geo, samples[1].m - samples[0].m, anchors, samples, height);
    for (const anchor of anchors)
      anchor.level = geo.attributes.position.getY(anchor.index * 2) * 69;
  }
  if (!anchors.length) return;
  const limits = new Map<Link, Constraint[]>();
  for (const seed of anchors) spread(seed, route, limits);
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
          index: anchor.index,
          x,
          z,
        },
        route,
        limits,
      );
    }
  }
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
      group.some((q) => q.sign > 0 && q.m <= u) &&
      group.some((q) => q.sign > 0 && q.m >= u)
    ) {
      const c = height(e.a.x + (u * e.dx) / 69, e.a.z + (u * e.dz) / 69) * 69;
      out = Math.max(out, c + 6.69);
    }
    for (const q of group) {
      const d = Math.abs(q.m - u) - q.span;
      if (d >= tie) continue;
      const m = Math.max(0, d);
      // Use a model clearance, not a surveyed height. Ease into a
      // 10.6% envelope and let the existing ground take over naturally.
      const ramp = m < 12 ? (m * m) / 24 : m - 6;
      const offset = q.sign * (out - q.level);
      const rise = 6.65 - ramp * 0.106 - offset;
      if (rise > 0) out += q.sign * rise * (1 - smoothstep(m, 80, tie));
    }
    return out / 69;
  }
  const cuts: number[] = [];
  const beams: Link[] = [];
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
    }
  }
  function shade() {
    if (beams.length) shadeBelow(geo, samples, beams);
  }
  function structure(batch: Details) {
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
  return { grade, cuts, structure, shade };
}
export type Levels = ReturnType<typeof overpasses>;
