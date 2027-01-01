import type { BufferGeometry } from "three";
import { supportSurface } from "./footing.ts";

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const eased = (v: number) => clamp(v) ** 2 * (3 - 2 * clamp(v));
const metres = 69;

// Public, optional interface proposed by the road team. A tile update can
// replace or remove it at any time. Units are metres, lateral left positive.
// Keep it separate from the deck used by traffic, pitch and route drawing.
export function walkLift(g: BufferGeometry, station: number, left: number) {
  const query = g.userData.footLift;
  if (typeof query !== "function") return 0;
  const lift = query(station, left);
  return Number.isFinite(lift) && lift >= 0 && lift <= 0.32 ? lift : 0;
}

// A short distance-domain response for the eye crossing a curb. The eye
// can ease up onto it, while a pedestrian's foot must use the exact height.
// No previous-frame state survives a scrub, teleport or route reversal.
function eyeLift(
  g: BufferGeometry,
  station: number,
  left: number,
  length: number,
) {
  if (typeof g.userData.footLift !== "function") return 0;
  let sum = 0;
  for (let j = -3; j <= 3; j++) {
    sum +=
      (4 - Math.abs(j)) *
      walkLift(g, Math.min(length, Math.max(0, station + j * 0.16)), left);
  }
  return sum / 16;
}

// At a tight bend, two different sections can cover the same XZ. The
// highest triangle can change by several centimetres in a single step.
// Estimate the local rise from the nearest pair of cross sections, using
// the signed distance to each line measured along the route. No frame
// history: jumping to a station always yields the same eye height.
function localRise(
  g: BufferGeometry, length: number, fraction: number, x: number, z: number,
) {
  if (g.userData.walk !== true || typeof g.userData.footLift === "function")
    return;
  const pos = g.getAttribute("position");
  const n = (pos?.count ?? 0) / 2 - 1;
  const step = length / n;
  if (pos?.itemSize !== 3 || n < 3 || !Number.isInteger(n) ||
      g.index?.count !== n * 6 || !(step >= 0.8 && step <= 2.5) ||
      !(fraction >= 0 && fraction <= 1)) return;
  const row = (j: number) => {
    const a = j * 2, b = a + 1;
    const ex = pos.getX(b) - pos.getX(a), ez = pos.getZ(b) - pos.getZ(a);
    const width = Math.hypot(ex, ez);
    if (width * metres < 0.5 || pos.getY(a) !== pos.getY(b)) return NaN;
    // Orient the normal using the nearby centre line, independently
    // of which end of a cross section comes first.
    const l = Math.max(a - 2, 0), r = Math.min(a + 2, 2 * n);
    const dx = pos.getX(r) + pos.getX(r + 1) - pos.getX(l) - pos.getX(l + 1);
    const dz = pos.getZ(r) + pos.getZ(r + 1) - pos.getZ(l) - pos.getZ(l + 1);
    const along = (x - pos.getX(a)) * ez - (z - pos.getZ(a)) * ex;
    const forward = dx * ez - dz * ex;
    if (Math.abs(forward) * metres < 0.01 * width) return NaN;
    return metres * along * Math.sign(forward) / width;
  };
  const i = Math.min(n - 1, Math.floor(fraction * n)), t = fraction * n - i;
  const left = Math.max(i - 1, 0), right = Math.min(i + 2, n);
  const a = row(left), b = row(i), c = row(i + 1), d = row(right);
  const y = (j: number) => pos.getY(j * 2) * metres;
  // A foreshortened or folded section cannot establish a steep grade.
  // Regularise the slope estimate before blending over row boundaries.
  const slope = (run: number, rise: number) =>
    run * rise / (run * run + (step * 0.235) ** 2);
  const before = slope(a - b, y(i) - y(left));
  const current = slope(b - c, y(i + 1) - y(i));
  const after = slope(c - d, y(right) - y(i + 1));
  const delta = 0.5 * (b + t * (c - b)) * (current + before + t * (after - before));
  return Number.isFinite(delta) ? delta : undefined;
}

export function eyeCorrection(
  g: BufferGeometry,
  length: number,
  fraction: number,
  left: number,
  x: number,
  z: number,
  deck: number,
) {
  const level = supportSurface(
    g,
    fraction,
    x * metres,
    z * metres,
    deck * metres,
    metres,
  );
  if (!level) return eyeLift(g, fraction * length, left, length);
  const exact = level.y - deck * metres;
  const estimate = localRise(g, length, fraction, x, z);
  // Keep the actual surface where it agrees. Fade to the local grade
  // when the highest triangle belongs to a different part of a bend.
  const delta = estimate === undefined
    ? exact
    : exact + (estimate - exact) * eased((Math.abs(estimate - exact) - 0.002) / 0.009);
  return (
    delta * (1 - eased((Math.abs(delta) - 0.08) / 0.14)) +
    eyeLift(g, fraction * length, left, length)
  );
}

// The excursion can move across or leave the route. Project the actual XZ
// onto successive nearby centre segments. Nearest-sample snapping produced
// staircase motion on slopes. Do not project onto an unrelated street below.
export function localFloor(
  g: BufferGeometry,
  length: number,
  fraction: number,
  x: number,
  z: number,
  fallback: number,
  terrain: number,
  onStation?: (index: number, offsetM: number) => void,
) {
  const p = g.getAttribute("position");
  if (!p || p.count < 4 || length <= 0) return fallback;
  const count = p.count / 2 - 1,
    at = count * fraction;
  const radius = Math.ceil((53 * count) / length);
  const start = Math.max(0, Math.floor(at) - radius),
    end = Math.min(count, Math.ceil(at) + radius);
  const units = (k: number) => 0.5 * (p.getX(k) + p.getX(k + 1));
  const depth = (k: number) => 0.5 * (p.getZ(k) + p.getZ(k + 1));
  const horizontal =
    Math.hypot(x - units(2 * Math.round(at)), z - depth(2 * Math.round(at))) *
    metres;
  let ax = units(start * 2),
    az = depth(start * 2);
  let best = Infinity,
    ratio = 0,
    left = 0,
    deck = fallback;
  for (let k = start; k < end; k++) {
    const j = k * 2,
      bx = units(j + 2),
      bz = depth(j + 2);
    const dx = bx - ax,
      dz = bz - az,
      step = dx * dx + dz * dz;
    if (step > 1e-14) {
      const t = clamp(((x - ax) * dx + (z - az) * dz) / step);
      const a = x - ax - t * dx,
        b = z - az - t * dz,
        sq = (a * a + b * b) * metres * metres;
      // At a crossing prefer the section closer to the departure station
      // if both centre lines are at the same radial distance.
      if (
        sq < best - 1e-6 ||
        (Math.abs(sq - best) <= 1e-6 &&
          Math.abs(k + t - at) < Math.abs(ratio * count - at))
      ) {
        const position = (k + t) / count;
        const y = p.getY(j) + (p.getY(j + 2) - p.getY(j)) * t;
        if (Math.abs(y - fallback) * metres <= 1.05 + horizontal * 0.23) {
          best = sq;
          ratio = position;
          deck = y;
          left = ((a * dz - b * dx) * metres) / Math.sqrt(step);
        }
      }
    }
    ax = bx;
    az = bz;
  }
  if (!Number.isFinite(best)) return terrain;
  const distance = Math.sqrt(best);
  if (distance >= 27.6) return terrain;
  onStation?.(ratio * count, distance);
  const surface =
    deck + eyeCorrection(g, length, ratio, left, x, z, deck) / metres;
  const mix = eased((distance - 5.865) / (27.6 - 5.865));
  return surface + (terrain - surface) * mix;
}
