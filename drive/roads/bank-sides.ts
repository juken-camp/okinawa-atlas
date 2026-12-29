import { MathUtils } from "three";
import { BRIDGE } from "../street-profile.ts";
import { levelAt } from "./spans.ts";
import { otherEnd, type Graph, type Link, type Node } from "./network.ts";

type Leg = { d: number; level: number };
type Grade = (x: number, z: number, e: Link, y: number) => number;

// At a connected driveway the coarse DEM can be an entire embankment
// too low. Carry a lower envelope along the recorded side road, enough
// for a short level entrance followed by a ramp. Never transfer height
// by proximity to the bank or across a second bridge or a grade change.
export function entries(graph: Graph): Grade | undefined {
  const rise = new Map<Node, Leg[]>();
  const side = (e: Link) =>
    !e.fill &&
    !e.structure &&
    !(e.bits & BRIDGE) &&
    !e.detail?.layer &&
    e.kind <= 10;
  for (const root of graph.nodes.values()) {
    if (root.links.length < 2) continue;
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
    for (const [node, d] of seen) {
      const list = rise.get(node);
      if (list) list.push({ d, level });
      else rise.set(node, [{ d, level }]);
    }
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
        const t = MathUtils.smoothstep(d, 5, 67);
        high = Math.max(high, MathUtils.lerp(p.level, 69 * h, t));
      }
    }
    approach(e.a, m);
    approach(e.b, e.metres - m);
    return high / 69;
  };
}
