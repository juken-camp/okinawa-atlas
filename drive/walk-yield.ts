// Lateral room for decorative actors on the visible walkway only. All
// coordinates are local metres. No changes to a route or road surface.
import type { Footing } from "./street-life.ts";

const radius = 0.525;
const reach = 2.8;
const bin = (m: number) => Math.floor(m / 6);
const key = (u: number, v: number) => u * 512 + v;

// Rebuild with the props, not per actor per frame. Walls stay line segments,
// so a long building or planter does not turn into a row of point obstacles.
export function walkingRoom() {
  const buckets = new Map<number, number[]>();
  const bins = (x: number, z: number, a: number, b: number, id: number) => {
    const i0 = bin(Math.max(-150, Math.min(x, a) - 4));
    const i1 = bin(Math.min(150, Math.max(x, a) + 4));
    const j0 = bin(Math.max(-150, Math.min(z, b) - 4));
    const j1 = bin(Math.min(150, Math.max(z, b) + 4));
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const k = key(i, j);
        const found = buckets.get(k);
        if (found) found.push(id);
        else buckets.set(k, [id]);
      }
  };
  let edges: readonly number[] = [],
    points: readonly number[] = [];
  function reset(walls: readonly number[], obstacles: readonly number[]) {
    buckets.clear();
    edges = walls;
    points = obstacles;
    for (let i = 0; i < walls.length; i += 4)
      bins(walls[i], walls[i + 1], walls[i + 2], walls[i + 3], i);
    for (let i = 0; i < obstacles.length; i += 2)
      bins(obstacles[i], obstacles[i + 1], obstacles[i], obstacles[i + 1], ~i);
  }
  function nudge(p: Footing, side: number, requested: number) {
    const footpath = p.w < 2.6;
    const start = footpath ? 0.26 : p.w * 0.5 + 0.35;
    const end = footpath ? Math.max(0.52, p.w * 0.5 - 0.21) : p.w * 0.5 + 1.5;
    const centre = 0.5 * (start + end);
    const x = p.x + p.dz * side * centre,
      z = p.z - p.dx * side * centre;
    const list = buckets.get(key(bin(x), bin(z)));
    let lo = start,
      hi = end;
    if (list)
      for (const id of list) {
        let a, b;
        if (id < 0) {
          a = points[~id];
          b = points[~id + 1];
        } else {
          a = edges[id];
          b = edges[id + 1];
          const u = edges[id + 2] - a,
            v = edges[id + 3] - b;
          const r = Math.max(
            0,
            Math.min(1, ((x - a) * u + (z - b) * v) / (u * u + v * v || 1)),
          );
          a += u * r;
          b += v * r;
        }
        const along = Math.abs((a - x) * p.dx + (b - z) * p.dz);
        if (along >= reach) continue;
        const across = centre + side * ((a - x) * p.dz - (b - z) * p.dx);
        if (across + radius <= start || across - radius >= end) continue;
        // The centre of the footway, rather than the actor's current sway,
        // determines which side of a post to pass on. Approach and departure
        // use the same eased curve, even when scrubbing backwards.
        const t = Math.min(1, (reach - along) / (reach - 0.64));
        const k = t * t * (3 - 2 * t);
        if (across <= centre)
          lo = Math.max(lo, start + (across + radius - start) * k);
        else hi = Math.min(hi, end + (across - radius - end) * k);
      }
    if (lo > hi) {
      // A soft buffer can be too wide in a narrow gap. The caller still
      // applies the exact wall, observer, sole and person clearance tests.
      return Math.max(start, Math.min(end, (lo + hi) * 0.5));
    }
    return Math.max(lo, Math.min(hi, requested));
  }
  return { reset, nudge };
}
