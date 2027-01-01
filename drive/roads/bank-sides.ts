import { MathUtils } from "three";
import { BRIDGE } from "../street-profile.ts";
import { levelAt } from "./spans.ts";
import { otherEnd, type Graph, type Link, type Node } from "./network.ts";

type Leg = {
  d: number;
  level: number;
  ramp?: { end: number; grade: number; edge: Link };
};
type Grade = (x: number, z: number, e: Link, y: number) => number;

// At a connected driveway the coarse DEM can be an entire embankment
// too low. Carry a lower envelope along the recorded side road, enough
// for a short level entrance followed by a ramp. Never transfer height
// by proximity to the bank or across a second bridge or a grade change.
export function entries(
  graph: Graph,
  banks = true,
  walks?: Set<number>,
  arms?: Map<Link, number>,
): Grade | undefined {
  const rise = new Map<Node, Leg[]>();
  function add(node: Node, leg: Leg) {
    const list = rise.get(node);
    if (list) list.push(leg);
    else rise.set(node, [leg]);
  }
  const side = (e: Link) =>
    !e.fill &&
    !e.structure &&
    !(e.bits & BRIDGE) &&
    !e.detail?.layer &&
    e.kind <= 10;
  for (const root of graph.nodes.values()) {
    if (root.links.length < 2) continue;
    // Where a source tag includes dry approach slabs, the surveyed grade
    // can stand well above the coarse coastal DEM. Use only its connected
    // continuation and release the grade before the first fork.
    const deck =
      root.links.length === 2 &&
      root.links.find(
        (e) =>
          e.structure &&
          (walks ? walks.has(e.structure.span.way) : e.structure.span.bearings),
      );
    if (deck && deck.structure) {
      const { span, start, end } = deck.structure;
      const m = deck.a === root ? start : end;
      if (m !== 0 && m !== span.line[span.line.length - 1][2]) continue;
      const level = levelAt(span, m) - 0.105;
      const path = new Map<Node, { d: number; edge: Link }>();
      let p = root,
        d = 0,
        edge = deck;
      while (d < 67 && p.links.length === 2 && !path.has(p)) {
        const next = p.links[0] === edge ? p.links[1] : p.links[0];
        if (!side(next) || next.kind !== deck.kind) break;
        if (
          !d &&
          (edge.dx * next.dx + edge.dz * next.dz) *
            ((edge.a === p) === (next.a === p) ? -1 : 1) <
            0.88
        )
          break;
        path.set(p, { d, edge: next });
        d += next.metres;
        p = otherEnd(next, p);
        edge = next;
      }
      const ramp = {
        end: Math.min(d, walks ? 16 : 67),
        grade: levelAt(span, m) - levelAt(span, m + (m === 0 ? 1 : -1)),
      };
      if (d > 12)
        for (const [node, leg] of path) {
          if (!span.pair) arms?.set(leg.edge, span.way);
          if (leg.d < ramp.end)
            add(node, { d: leg.d, level, ramp: { ...ramp, edge: leg.edge } });
        }
      continue;
    }
    if (!banks) continue;
    const road = root.links.find((e) => e.fill);
    if (!road?.fill || !root.links.some(side)) continue;
    const { bank, start, end } = road.fill;
    const m = root === road.a ? start : end;
    const level = levelAt(bank, m) - 0.055;
    const seen = new Map<Node, number>([[root, 0]]);
    const queue = [root];
    for (let i = 0; i < queue.length; i++) {
      const p = queue[i],
        d = seen.get(p)!;
      for (const e of p.links) {
        if (!side(e)) continue;
        const q = otherEnd(e, p),
          next = d + e.metres;
        if (
          next >= 90 ||
          next >= (seen.get(q) ?? Infinity) ||
          q.links.some((k) => k.fill)
        )
          continue;
        seen.set(q, next);
        queue.push(q);
      }
    }
    for (const [node, d] of seen) add(node, { d, level });
  }
  if (!rise.size) return;
  return (x, z, e, h) => {
    if (!side(e)) return h;
    const m = MathUtils.clamp(
      ((x - e.a.x) * e.dx + (z - e.a.z) * e.dz) * 69,
      0,
      e.metres,
    );
    let high = 69 * h;
    function approach(node: Node, s: number) {
      const starts = rise.get(node);
      if (!starts) return;
      for (const p of starts) {
        const d = s + p.d;
        const a = p.ramp;
        // The leg is directed. Projecting the next node back on this
        // edge would raise an uphill approach twice at its entrance.
        if (a && a.edge !== e) continue;
        const t = MathUtils.smoothstep(
          d,
          walks ? 2 : a ? a.end * 0.6 : 5,
          a?.end ?? 67,
        );
        // With the walk on its own graph this road is secondary.
        // Match its existing recessed asphalt in either direction.
        const y = MathUtils.lerp(p.level + (a?.grade ?? 0) * d, 69 * h, t);
        high = walks ? y : Math.max(high, y);
      }
    }
    approach(e.a, m);
    approach(e.b, e.metres - m);
    return high / 69;
  };
}
