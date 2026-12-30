import { BRIDGE, UNPAVED } from "../street-profile.ts";
import type { Station } from "./openings.ts";
import type { CrossPaint } from "./cross-paint.ts";

export type Crossing = {
  m: number;
  paint: CrossPaint;
  approach?: 1 | 2;
};

// Find one through movement between two signal-controlled crossings.
// A pair of zebra markings alone is not a junction. Require a single
// central opening on both sides, away from either crossing, and stay on
// the same ground-level road. Do not change paint shared by other arms.
function through(a: Crossing, b: Crossing, samples: Station[], step: number) {
  const gap = b.m - a.m;
  // A station carries its closest crossing for up to 20 m.
  if (gap < 12 || gap > 40 || a.paint.code !== 3 || b.paint.code !== 3)
    return false;
  const start = Math.round((a.m - samples[0].m) / step);
  const end = Math.round((b.m - samples[0].m) / step);
  const { dx, dz } = samples[start];
  for (const { u, v } of [a.paint, b.paint])
    if (Math.abs(dx * u + dz * v) < 0.9 * Math.hypot(u, v)) return false;
  let first = -1,
    last = -1,
    both = false;
  for (let i = start; i <= end; i++) {
    const s = samples[i];
    if (
      !s.link ||
      s.link.kind > 10 ||
      s.link.detail?.layer ||
      s.bits & (BRIDGE | UNPAVED) ||
      dx * s.dx + dz * s.dz < 0.9
    )
      return false;
    if (Math.max(s.left, s.right) <= 0.5) continue;
    if (last >= 0 && i !== last + 1) return false;
    if (first < 0) first = i;
    last = i;
    if (Math.min(s.left, s.right) > 0.5) both = true;
  }
  if (!both || (last - first) * step < 2.5) return false;
  const near = samples[first].m - a.m,
    far = b.m - samples[last].m;
  return Math.min(near, far) >= 3.2 && Math.abs(near - far) <= 0.33 * gap;
}

export function approaches(
  crossings: Crossing[],
  samples: Station[],
  step: number,
) {
  if (crossings.length < 2) return;
  // Preserve nearest-point tie breaking and the original crossing order.
  const byDistance = [...crossings].sort((a, b) => a.m - b.m);
  let previous = false;
  for (let i = 1; i < byDistance.length; i++) {
    const a = byDistance[i - 1],
      b = byDistance[i];
    const pair = through(a, b, samples, step);
    // Three adjacent crossings with two openings have no unique pair.
    if (pair && previous) {
      delete byDistance[i - 2].approach;
      delete a.approach;
    } else if (pair) {
      a.approach = 1;
      b.approach = 2;
    }
    previous = pair;
  }
}
