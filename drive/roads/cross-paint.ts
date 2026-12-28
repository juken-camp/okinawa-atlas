import { type Joined, alongFootway, connectBars } from "./linked-crossings.ts";
import { BRIDGE, UNPAVED } from "../street-profile.ts";
import type { Link, Node, Segment } from "./network.ts";

// Centre and tangent of a recorded crossing. Keep separate from the
// direction of travel: a walker can leave the street at the very node
// whose marking spans that street. Store half-width in the tangent length.
export type CrossPaint = {
  x: number;
  z: number;
  u: number;
  v: number;
  code: number;
  tactile: number;
};
type Along = { m: number; paint: CrossPaint };
const key = (x: number, z: number) =>
  Math.round(x * 128) * 2097152 + Math.round(z * 128);
function connected(e: Link) {
  return e.kind < 10 && !(e.bits & (BRIDGE | UNPAVED)) && !e.detail?.layer;
}
export function crossPaint(nodes: Iterable<Node>, controls: Segment[]) {
  const spans: Joined[] = [];
  const byPoint = new Map<Segment, CrossPaint>();
  const byEdge = new Map<Link, Along[]>();
  const marked = new Map<number, Segment | null>();
  for (const row of controls) {
    if ((row[6]?.marking ?? 0) < 2) continue;
    const k = key(row[1], row[2]);
    marked.set(k, marked.has(k) ? null : row);
  }
  if (marked.size) {
    const matched = new Map<number, Node | null>();
    for (const p of nodes) {
      const k = key(p.x, p.z);
      if (marked.has(k)) matched.set(k, matched.has(k) ? null : p);
    }
    // A paint centre exactly at a mapped junction has no unique tangent.
    // Do not stamp the same stripes across all of its arms.
    for (const [k, p] of matched) {
      const row = marked.get(k);
      if (!row || !p || p.links.length !== 2) continue;
      const [a, b] = p.links;
      if (!connected(a) || !connected(b)) continue;
      const s = a.b === p ? 1 : -1,
        t = b.a === p ? 1 : -1;
      if (s * t * (a.dx * b.dx + a.dz * b.dz) < 0.79) continue;
      const x = a.dx * s + b.dx * t,
        z = a.dz * s + b.dz * t;
      const half = (a.width + b.width) * 0.25;
      const factor = half / Math.hypot(x, z);
      const paint = {
        x: p.x,
        z: p.z,
        u: x * factor,
        v: z * factor,
        code: row[6]!.marking!,
        tactile: row[6]?.tactile ?? 0,
      };
      const heading = row[6]?.axis;
      if (heading !== undefined) alongFootway(paint, heading);
      byPoint.set(row, paint);
      for (const arm of p.links) {
        let q: Node = p,
          e: Link = arm,
          m = 0;
        while (m < 9) {
          let entries = byEdge.get(e);
          if (!entries) byEdge.set(e, (entries = []));
          entries.push({ m: e.a === q ? -m : e.metres + m, paint });
          m += e.metres;
          q = q === e.a ? e.b : e.a;
          if (q === p || q.links.length !== 2) break;
          e = q.links[0] === e ? q.links[1] : q.links[0];
          if (!connected(e) || Math.abs(e.dx * x + e.dz * z) < 1.55) break;
        }
      }
    }
    for (const [k, a] of matched) {
      const first = marked.get(k);
      const pair = first?.[6]?.pair;
      if (!a || !first || !pair) continue;
      const [dx, dz] = pair;
      const next = key(a.x + dx / 128, a.z + dz / 128);
      if (next <= k) continue;
      const b = matched.get(next),
        second = marked.get(next);
      const back = second?.[6]?.pair;
      if (!b || !second || !back || back[0] !== -dx || back[1] !== -dz)
        continue;
      const left = byPoint.get(first),
        right = byPoint.get(second);
      if (left && right && connectBars(a, b, left, right))
        spans.push({ a, b, paint: left });
    }
  }
  function along(e: Link, m: number) {
    const all = byEdge.get(e);
    if (!all) return;
    let best: CrossPaint | undefined,
      d = 10;
    for (const entry of all) {
      const gap = Math.abs(entry.m - m);
      if (gap < d) {
        best = entry.paint;
        d = gap;
      }
    }
    return best;
  }
  return { byPoint, along, spans };
}
