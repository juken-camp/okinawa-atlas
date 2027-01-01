import type { BufferAttribute, InterleavedBufferAttribute } from "three";
import { wrap } from "./journey-camera.ts";

type Plan = { x: number; z: number };
type Path = {
  at: (t: number) => Plan;
  points: readonly Plan[];
  lengths: readonly number[];
  length: number;
};
type Offset = BufferAttribute | InterleavedBufferAttribute;
type Span = {
  from: number; to: number;
  dx: number; dz: number;
  ux: number; uz: number;
  vx: number; vz: number;
  lateral: number;
};
type Aim = { bearing: number; gain: number };
const ease = (t: number) => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
const lead = 12, trail = 10, reach = 6;

// When the walk network switches between a road centreline and a
// separately mapped footway, a pair of short turns can stand in for
// one continuous sidewalk. Only consider near-parallel approaches.
function junctions({ points, lengths, at, length }: Path) {
  const spans: Span[] = [];
  const last = lengths.length - 1;
  const metres = length / lengths[last];
  if (!(length > 16 && Number.isFinite(metres) && metres > 0)) return spans;
  for (let j = 1; j < last; j++) {
    const from = lengths[j] * metres;
    if (from < 7 || (lengths[j + 1] - lengths[j]) * metres > 7.2) continue;
    const a = points[j], l = at((from - reach) / length);
    let ux = (a.x - l.x) * 69, uz = (a.z - l.z) * 69;
    const n = Math.hypot(ux, uz);
    if (n < 5.7) continue;
    ux /= n;
    uz /= n;
    for (let k = j + 1; k < last && k < j + 8; k++) {
      const to = lengths[k] * metres;
      if (to - from > 7.2 || to > length - 7) break;
      if (to - from < 1.5) continue;
      const b = points[k];
      const lateral = ((b.x - a.x) * uz - (b.z - a.z) * ux) * 69;
      if (Math.abs(lateral) < 0.8 * (to - from)) continue;
      const r = at((to + reach) / length);
      let vx = (r.x - b.x) * 69, vz = (r.z - b.z) * 69;
      const d = Math.hypot(vx, vz);
      if (d < 5.7) continue;
      vx /= d;
      vz /= d;
      if (ux * vx + uz * vz < 0.91) continue;
      spans.push({
        from, to, ux, uz, vx, vz, lateral,
        dx: (r.x - l.x) * 69, dz: (r.z - l.z) * 69,
      });
      j = k;
      break;
    }
  }
  return spans;
}

const none = { bearing: 0, gain: 0 };
function sidewalk(s: Span, offsets: Offset, length: number): Aim {
  if (offsets.itemSize !== 1 || offsets.count < 4 || offsets.count % 2) return none;
  const sample = (m: number) => {
    const i = (m / length) * (offsets.count / 2 - 1);
    const a = offsets.getX(2 * Math.floor(i));
    return a + (offsets.getX(2 * Math.ceil(i)) - a) * (i % 1);
  };
  const a = sample(s.from - reach), b = sample(s.to + reach);
  if (!(Math.abs(a) <= 10 && Math.abs(b) <= 10)) return none;
  // A real crossing also connects parallel streets. Only attenuate a
  // turn when the signed observer offsets cancel most of the jog.
  const aligned = 1 - Math.abs(s.lateral + b - a) / Math.abs(s.lateral);
  if (aligned <= 0.58) return none;
  const x = s.dx + s.vz * b - s.uz * a;
  const z = s.dz - s.vx * b + s.ux * a;
  return { bearing: Math.atan2(-x, -z), gain: ease((aligned - 0.58) / 0.18) };
}

export function walkFocus(path: Path) {
  const spans = junctions(path);
  if (!spans.length) return;
  const { length } = path;
  let seen = new Map<Span, Aim>(), pending = new Map<Span, Aim>();
  return {
    // Freeze only what the viewer saw. A tile finishing during a pause
    // must not swing the view. Fresh seeks can use the updated offsets.
    painted() {
      const previous = seen;
      seen = pending;
      pending = previous;
    },
    heading(offsets: Offset, t: number, yaw: number, lift: number, liftTurn = 0) {
      pending.clear();
      const m = length * t;
      let lo = 0, hi = spans.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (spans[mid].to + trail < m) lo = mid + 1;
        else hi = mid;
      }
      let sum = 0, weight = 0;
      for (let i = lo; i < spans.length; i++) {
        const s = spans[i];
        if (s.from - lead > m) break;
        const aim = seen.get(s) ?? sidewalk(s, offsets, length);
        pending.set(s, aim);
        if (!aim.gain) continue;
        const enter = Math.min(lead, s.from), leave = Math.min(trail, length - s.to);
        const fade = ease((m - s.from + enter) / (enter - 2))
          * ease((s.to + leave - m) / (leave - 1));
        // Measure the correction at eye level, then fade it once. The
        // underlying bearing already blends toward the overhead view.
        const turn = wrap(aim.bearing - (yaw - liftTurn));
        const gate = fade * aim.gain * ease((2.5 - Math.abs(turn)) / 0.65);
        sum += turn * gate;
        weight += gate;
      }
      return yaw + 0.86 * (1 - lift) * sum / Math.max(1, weight);
    },
  };
}
