import type { BufferGeometry } from "three";
import { supportSurface } from "./footing.ts";
import { BRIDGE } from "./street-profile.ts";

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

// At an inside corner two different parts of the same street can be
// equally close. Never average between storeys or near a portal.
function openGround(
  g: BufferGeometry, start: number, from: number, to: number, length: number,
) {
  const { tags, under } = g.userData;
  if (!tags || !under || typeof g.userData.footLift === "function") return false;
  const cover = g.getAttribute("cover");
  const p = g.getAttribute("position");
  const last = p.count / 2 - 1;
  const rise = 0.10 * length / (last * metres);
  const low = Math.max(0, Math.floor(Math.min(start, from, to)) - 2);
  const high = Math.min(last, Math.ceil(Math.max(start, from, to)) + 2);
  for (let i = low; i <= high; i++) {
    if (!Number.isFinite(tags[i]) || (tags[i] & BRIDGE) || under[i] !== 0)
      return false;
    if (cover && cover.getX(i * 2) !== 0) return false;
    if (i > low && !(Math.abs(p.getY(i * 2) - p.getY(i * 2 - 2)) <= rise))
      return false;
  }
  return true;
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
  onStation?: (index: number, offsetM: number, eyeOffset: number) => void,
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
  const nearby: { t: number; left: number; y: number; sq: number }[] = [];
  let approach = false;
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
      // Save the local minima only. Two adjacent projections can
      // straddle the same vertex by a few cm. Count that branch once.
      if (onStation && t < 1 && (t > 0 || approach) && sq < 27.6 ** 2) {
        const row = {
          t: (k + t) / count, sq,
          y: p.getY(j) + (p.getY(j + 2) - p.getY(j)) * t,
          left: ((a * dz - b * dx) * metres) / Math.sqrt(step),
        };
        const prior = nearby[nearby.length - 1];
        if (!prior || (row.t - prior.t) * length >= 1.5) nearby.push(row);
        else if (sq < prior.sq) nearby[nearby.length - 1] = row;
      }
      approach = t === 1;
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
  const level = (t: number, side: number, y: number, d: number) => {
    const surface = y + eyeCorrection(g, length, t, side, x, z, y) / metres;
    const mix = eased((d - 5.865) / (27.6 - 5.865));
    return surface + (terrain - surface) * mix;
  };
  const floor = level(ratio, left, deck, distance);
  const verge = eased((distance - 3.5) / 7.5);
  const width = 1.25 + 1.3 * eased((distance - 1.5) / 3) + 0.4 * verge;
  const limit = distance + width;
  let sum = 0, weight = 1;
  for (const other of nearby) {
    const span = Math.abs(other.t - ratio) * length;
    if (span < 1.5 || span > 38 || other.sq >= limit * limit) continue;
    if (Math.abs(other.y - fallback) * metres > 1.05 + horizontal * 0.23) continue;
    if (!openGround(g, at, ratio * count, other.t * count, length)) continue;
    const d = Math.sqrt(other.sq);
    const rise = level(other.t, other.left, other.y, d) - floor;
    const change = Math.abs(rise) * metres;
    const step = Math.abs(deck - other.y) * metres;
    // Further from both centrelines a gentle slope can put the two
    // projections farther apart vertically. Keep a much lower limit
    // beside a lane, across a short link or on a steeper grade.
    const range = 1 + verge * eased((span - 6) / 6)
      * eased((0.055 - step / span) / 0.012);
    // Give two estimates equal weight where they exchange priority.
    // Keep all local candidates through a three-way tie so swapping
    // second place cannot switch the camera to the opposite slope.
    const margin = eased(span - 1.5) * eased((38 - span) / 3)
      * eased((0.38 * range - change) / 0.06) * eased((0.5 * range - step) / 0.08);
    const mix = margin * eased(0.5 - 0.5 * Math.max(0, d - distance) / width);
    const w = mix / (1 - mix);
    sum += rise * w;
    weight += w;
  }
  // Purely spatial, with no inertia after a stop. Even when several
  // branches overlap, retain the same eye clearance as for one pair.
  const bound = (0.19 + 0.19 * verge) / metres;
  const shift = Math.max(-bound, Math.min(bound, sum / weight));
  onStation?.(ratio * count, distance, shift);
  return floor;
}
