// Lateral room for decorative actors on the visible walkway only. All
// coordinates are local metres. No changes to a route or road surface.
import type { BufferGeometry } from "three";
import { walkingLine } from "./walk-flow.ts";
import { passOffset, type Footing } from "./street-life.ts";
import { walkingCourse } from "./walk-course.ts";

const inner = (w: number) => (w < 2.6 ? 0.26 : w / 2 + 0.35);
const outer = (w: number) =>
  w < 2.6 ? Math.max(0.52, w / 2 - 0.21) : w / 2 + 1.5;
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
  function nudge(p: Footing, side: number, requested: number, inset = 0) {
    const normal = inner(p.w), end = outer(p.w);
    // Keep the same side of a post even as eye clearance changes.
    const centre = 0.5 * (normal + end);
    const start = normal - inset;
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
  const course = walkingCourse();
  function follow(
    p: Footing & { m: number }, side: number, dir: number, id: number,
    eyeX: number, eyeZ: number, g: BufferGeometry, length: number,
    ox: number, oz: number, metres: number,
  ) {
    const lane = course(p, side, dir, g, length, ox, oz, metres);
    const q = lane ?? p;
    const ex = eyeX - q.x, ez = eyeZ - q.z;
    const observer = side * (ex * q.dz - ez * q.dx);
    const line = walkingLine(q.w, dir, p.m, id);
    const gap = Math.hypot(ex - side * line * q.dz, ez + side * line * q.dx);
    const preferred = lane
      ? passAlong(q.w, gap, observer, line)
      : passOffset(q.w, gap, observer, line);
    const lead = lane && g.userData.walk === true && dir > 0
      ? frontClearance(p, q, observer, gap)
      : 0;
    const inset = 0.10 * lead;
    const target = preferred + lead * (inner(q.w) - preferred) - inset;
    const u = side * nudge(q, side, target, inset);
    return {
      x: q.x + q.dz * u,
      z: q.z - q.dx * u,
      yaw: Math.atan2(q.dx * dir, q.dz * dir),
    };
  }
  return { reset, nudge, follow };
}

function smooth(v: number) {
  const t = Math.max(0, Math.min(1, v));
  return t * t * (3 - 2 * t);
}
function passAlong(w: number, gap: number, eye: number, line: number) {
  const near = Math.abs(eye - line);
  if (gap >= 6.5 || near >= 0.94) return line;
  const min = inner(w), max = outer(w);
  // Keep the preferred side stable around the walking camera's usual
  // path, slightly inside the middle of the available corridor.
  const range = Math.max(0.16, (max - min) * 0.28) + 0.35 * smooth((gap - 1.5) / 2.5);
  const u = smooth(0.5 + (eye - (0.3 * min + 0.7 * max)) / (2 * range));
  const front = Math.min(max, eye + 0.96);
  const other = front + (Math.max(min, eye - 0.96) - front) * u;
  return line + (other - line) * smooth((6.5 - gap) / 4.8) * smooth((0.94 - near) / 0.46);
}

// A walker travelling with the viewer can stay a few metres ahead for
// many seconds. Keep their existing curb-side stream instead of steering
// them through the centre of the view towards oncoming pedestrians.
// A full response still leaves 25 cm between the body's centre and the
// lane edge. Defer to ordinary passing on paths, turns and off-axis views.
function frontClearance(p: Footing, q: Footing, eye: number, gap: number) {
  const across = eye - q.w * 0.5;
  if (gap >= 11 || q.w <= 2.6 || across <= -0.46 || across >= 2.4) return 0;
  // The tangent of a distant person's street can differ from the
  // viewer's. Allow more room for that uncertainty at a distance,
  // narrowing the response as the two pass shoulder to shoulder.
  const far = smooth((gap - 0.46) / 0.9);
  const close = smooth((across - 0.565) / 0.25);
  const aligned = close + far * (smooth((across + 0.43) / 1.1) - close);
  // A large separation of the walking course and the route indicates
  // a bend or a change of width. Keep ordinary yielding there, with
  // a slightly longer hold on the chosen side when passing.
  const turn = Math.hypot(q.x - p.x, q.z - p.z);
  const passing = 0.27 * smooth((4.5 - gap) / 2.5);
  return (
    smooth((11 - gap) / 6) *
    smooth((q.w - 2.6) / 0.95) *
    aligned *
    smooth((2.4 - across) / 0.8) *
    smooth((0.5 + passing - turn) / 0.5)
  );
}
