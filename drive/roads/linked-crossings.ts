import { ONE_WAY, laneCount } from "../street-profile.ts";
import type { Link, Node } from "./network.ts";
import type { CrossPaint } from "./cross-paint.ts";

export type Joined = { a: Node; b: Node; paint: CrossPaint };

// The measured footway heads across the carriageway. Its normal drives
// both the projection of the white bars and the stop-line setback.
export function alongFootway(p: CrossPaint, angle: number) {
  const d = (angle * Math.PI) / 180;
  const x = Math.sin(d),
    z = -Math.cos(d);
  const dot = x * p.u + z * p.v,
    half = Math.hypot(p.u, p.v);
  if (Math.abs(dot) < 0.89 * half) return;
  const r = half ** 2 / dot;
  p.u = x * r;
  p.v = z * r;
}

function facing(e: Link, x: number, z: number) {
  if (!(e.bits & ONE_WAY) || laneCount(e.bits) < 2) return 0;
  return (e.dx * z - e.dz * x) * (e.detail?.reverse ? -1 : 1);
}

// A pair of controls on its own proves nothing about the refuge in the
// gap. The caller must have a reciprocal OSM edge with marked endpoints
// and no intermediate node. Look from both carriageways into the gap.
export function connectBars(a: Node, b: Node, p: CrossPaint, q: CrossPaint) {
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  if (d < 5 / 69 || d > 19 / 69) return false;
  const x = (b.x - a.x) / d,
    z = (b.z - a.z) / d;
  if (
    a.links.some((e) => facing(e, x, z) < 0.9) ||
    b.links.some((e) => facing(e, -x, -z) < 0.9)
  )
    return false;
  const reach = (n: Node) =>
    n.links.reduce((r, e) => r + e.width / Math.abs(facing(e, x, z)), 0) * 0.25;
  const l = reach(a),
    r = reach(b),
    gap = d * 69 - l - r;
  if (gap < 0.35 || gap > 7.6) return false;
  const half = (l + d * 69 + r) / 2;
  const axis = {
    x: (a.x + b.x) * 0.5 + (x * (r - l)) / 138,
    z: (a.z + b.z) * 0.5 + (z * (r - l)) / 138,
    u: z * half,
    v: -x * half,
  };
  Object.assign(p, axis);
  Object.assign(q, axis);
  return true;
}
