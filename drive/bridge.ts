import { BRIDGE, NO_WALK, SIDEWALK, UNPAVED } from "./street-profile";
import type { Batch } from "./palm";
type V = [number, number, number];
type Deck = {
  x: number;
  z: number;
  dx: number;
  dz: number;
  y: number;
  w: number;
  tags: number;
  under: number;
};

// The bridge span is tagged on the matched OSM centreline. The section,
// parapets and posts are illustrative. Sweep both edges on the same graded
// deck as the camera, including for paths that are curved in plan.
export function bridgeRails(
  trim: Batch,
  at: (m: number) => Deck,
  station: number,
  length: number,
  walk: boolean,
  boundary: (a: V, b: V) => void,
) {
  let spans = 0;
  const start = Math.max(0, Math.floor((station - 155) / 2) * 2);
  const end = Math.min(length, station + 173);
  const edge = (p: Deck, side: number, out: number, h: number): V => {
    const r =
      p.w * 0.5 +
      out +
      (p.w < 2.6
        ? 0.14
        : p.tags & (NO_WALK | UNPAVED)
          ? walk
            ? 1.32
            : 0.63
          : p.w < 4.5 && !walk && !(p.tags & SIDEWALK)
            ? 0.44
            : 1.84);
    return [p.x + side * p.dz * r, p.y + h, p.z - side * p.dx * r];
  };
  for (let m = start; m < end; m += 2) {
    const a = at(m),
      b = at(Math.min(m + 2, length));
    if (
      !(a.tags & BRIDGE) ||
      a.under ||
      b.under ||
      a.dx * b.dx + a.dz * b.dz < 0.6
    )
      continue;
    if (!(b.tags & BRIDGE)) {
      b.tags = a.tags;
      b.w = a.w;
    }
    spans++;
    for (const s of [-1, 1]) {
      const p = edge(a, s, 0, 0),
        q = edge(b, s, 0, 0);
      if (Math.hypot(q[0] - p[0], q[2] - p[2]) > 5.8) continue;
      boundary(p, q);
      // Sweep the cross section instead of placing disconnected boxes.
      function beam(y: number, h: number, r: number, tint: number) {
        const l = (p: Deck, o: number, t: number) =>
          edge(p, s, o * r, y + h * t);
        for (const side of [-1, 1]) {
          const start = side * s > 0 ? b : a,
            end = start === a ? b : a;
          trim.quad(
            l(start, side, 0),
            l(end, side, 0),
            l(end, side, 1),
            l(start, side, 1),
            tint,
          );
        }
        trim.quad(l(a, -s, 1), l(b, -s, 1), l(b, s, 1), l(a, s, 1), tint);
        trim.quad(l(a, s, 0), l(b, s, 0), l(b, -s, 0), l(a, -s, 0), tint);
      }
      beam(-0.36, 0.64, 0.15, 0xa29f98);
      beam(0.55, 0.075, 0.053, 0x858d90);
      beam(0.83, 0.061, 0.048, 0x858d90);
      beam(1.067, 0.1, 0.064, 0xbac1ba);
      const yaw = Math.atan2(a.dx, a.dz);
      trim.box(p[0], p[1] + 0.705, p[2], 0.112, 0.878, 0.095, 0x777d7e, yaw);
      trim.box(p[0], p[1] + 0.31, p[2], 0.187, 0.068, 0.173, 0x63676b, yaw);
      if (m % 8 === 0)
        trim.box(p[0], p[1] + 0.953, p[2], 0.127, 0.108, 0.112, 0xe6b140, yaw);
    }
  }
  return spans;
}
