import { BRIDGE, ONE_WAY, UNPAVED, laneCount } from "../street-profile.ts";
import type { Graph, Link } from "./network.ts";
import type { Station } from "./openings.ts";
import { flow } from "./placement.ts";

type Gap = NonNullable<Station["median"]> & {
  flat: boolean;
  link: Link;
  offset: number;
};
const eligible = (e: Link) =>
  e.kind >= 6 &&
  e.kind <= 9 &&
  e.bits & ONE_WAY &&
  !(e.bits & UNPAVED) &&
  laneCount(e.bits) >= 2;
const level = (a: Link, b: Link) =>
  !((a.bits ^ b.bits) & BRIDGE) &&
  (a.detail?.layer ?? 0) === (b.detail?.layer ?? 0);

// This is a rendering inference, never a connection or restriction.
// The right of moving traffic can be the left of a reversed walking
// route. A paired road must have the opposite *traffic* direction.
function gap(s: Station, graph: Graph): Gap | undefined {
  const a = s.link;
  if (!a || !eligible(a)) return;
  const side = flow(s) > 0 ? -1 : 1;
  const known = side < 0 ? s.sideR : s.sideL;
  if (known === 2 || known === 3) return;
  let b: Link | undefined,
    dist = 19;
  for (const [e, d] of graph.parallels(s, s.nx, s.nz, 19)) {
    const across = d * side;
    if (
      e === a ||
      across < 1.1 ||
      across >= dist ||
      !level(a, e) ||
      e.kind >= 10
    )
      continue;
    b = e;
    dist = across;
  }
  if (!b || !eligible(b)) return;
  const tangent = b.dz * s.nx - b.dx * s.nz;
  if (side * tangent * (b.detail?.reverse ? -1 : 1) < 0.967) return;
  const inner = s.width * 0.5 + 0.32,
    outer = dist - (b.width * 0.5) / Math.abs(tangent) - 0.32;
  if (outer - inner < 0.66 || outer - inner > 7.05) return;
  // Never turn a wide painted buffer into a raised obstacle.
  let flat = outer - inner > 5.45;
  // A side arm can start on the opposite carriageway, even if it
  // never joins our way. Also reject a third road within the gap.
  const m = ((inner + outer) * 0.5 * side) / 69;
  if (
    graph.nearLane(
      s.x + m * s.nx,
      s.z + m * s.nz,
      (outer - inner) * 0.5 + 0.88,
      (e) =>
        e !== a &&
        e !== b &&
        level(a, e) &&
        Math.abs(e.dz * s.nx - e.dx * s.nz) < 0.94,
    )
  )
    flat = true;
  // Suppress the median near traffic controls, including unmarked
  // pedestrian crossings and signals on the opposing side.
  for (const [, x, z] of graph.controls) {
    const u = (x - s.x) * 69,
      v = (z - s.z) * 69;
    const d = (u * s.nx + v * s.nz) * side;
    if (d >= -1.3 && d <= dist + 1.3 && Math.abs(u * s.nz - v * s.nx) < 5.2)
      flat = true;
  }
  return { side, inner, outer, flat, link: b, offset: dist * side };
}

// Require a persistent pair. Bound fluctuations caused by rounding of
// either centreline. Never expand the island beyond a measured gap.
export function fitDividers(
  graph: Graph,
  samples: Station[],
  mouths: Set<number>,
) {
  const gaps = samples.map((s) => gap(s, graph));
  let i = 0;
  while (i < gaps.length) {
    const start = i,
      first = gaps[i++];
    if (!first) continue;
    while (i < gaps.length) {
      const a = gaps[i - 1]!,
        b = gaps[i];
      if (
        !b ||
        a.side !== b.side ||
        Math.abs(a.outer - b.outer) > 0.85 ||
        Math.abs(a.inner - b.inner) > 0.65
      )
        break;
      i++;
    }
    if (samples[i - 1].m - samples[start].m < 10.5) continue;
    for (let k = start; k < i; k++) {
      const s = samples[k],
        g = gaps[k]!,
        right = g.side < 0;
      const lip = right ? "vergeR" : "vergeL";
      s[lip] = Math.min(0.68, s[lip]);
      s[right ? "sideR" : "sideL"] = 1;
      s[right ? "paveR" : "paveL"] = 0;
      mouths.add(Math.round(s.m / 2) * 3 + g.side);
      if (s.bits & BRIDGE) continue;
      s.pavedGap = g;
      s.opposite = { link: g.link, offset: g.offset };
      if (g.flat) continue;
      const a = gaps[Math.max(k - 1, start)]!,
        b = gaps[Math.min(k + 1, i - 1)]!;
      const outer = Math.min(g.outer, (a.outer + b.outer + 2 * g.outer) * 0.25);
      if (outer - g.inner > 0.58) s.median = { ...g, outer };
    }
  }
}

export function dividerSections(samples: Station[]) {
  const kept: number[][] = [];
  for (const s of samples) {
    if (!s.median) continue;
    const { side, inner, outer } = s.median;
    if ((side < 0 ? s.right : s.left) > 0.01) {
      s.median = undefined;
      continue;
    }
    kept.push([s.index, inner * side, outer * side]);
  }
  // Do not leave tiny isolated stubs between two consecutive openings.
  let i = 0;
  while (i < samples.length) {
    const a = samples[i].median,
      j = i++;
    if (!a) continue;
    while (samples[i]?.median?.side === a.side) i++;
    if (samples[i - 1].m - samples[j].m < 6)
      for (let k = j; k < i; k++) samples[k].median = undefined;
  }
  return kept.filter(([i]) => samples[i - samples[0].index].median);
}
