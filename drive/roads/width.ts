import {
  BRIDGE,
  NO_WALK,
  ONE_WAY,
  SIDEWALK,
  UNPAVED,
  crossWidth,
  laneCount,
} from "../street-profile.ts";
import type { Detail } from "./supplement.ts";
import type { Link } from "./network.ts";

export const ROAD_CLASS = 1,
  LANE_COUNT = 2,
  WIDTH = 4,
  RANGE = 8,
  SIDE = 16,
  FOOT = 32,
  AREA = 64,
  HISTORICAL = 128;

function measure(kind: number, bits: number, detail?: Detail) {
  const n = laneCount(bits);
  if (kind < 3 || !detail) return 0;
  // Recorded widths may include shoulders. Reject strong disagreement
  // with the mapped lane count instead of squeezing multiple lanes into one.
  if (detail.dm && (!n || detail.dm >= n * 22)) return WIDTH;
  if (detail.rank) return detail.rank > 10 ? HISTORICAL : RANGE;
  return 0;
}

export function source(e?: Link) {
  if (!e) return 0;
  const { kind, bits, detail } = e;
  if (detail?.foot) return FOOT;
  return (
    ROAD_CLASS |
    (laneCount(bits) ? LANE_COUNT : 0) |
    measure(kind % 10, bits, detail) |
    (detail?.right || detail?.left || bits & (SIDEWALK | NO_WALK) ? SIDE : 0)
  );
}

export function carriageway(kind: number, bits: number, detail?: Detail) {
  const origin = measure(kind, bits, detail);
  if (origin === WIDTH && detail)
    return Math.max(2.65, Math.min(12.4, detail.dm! / 10));
  const n = laneCount(bits);
  // One OSM way may represent only one direction. A broad road-class
  // estimate may include the median or extra turning space. Bound the
  // inferred through width per lane, leaving literal widths untouched.
  const span = (w: number) =>
    kind >= 6 && bits & ONE_WAY && (n === 2 || n === 3)
      ? Math.max(3.14 * n, Math.min(w, 3.5 * n))
      : w;
  const base = span(crossWidth(kind, bits));
  if (!origin || !detail) return base;
  const k = detail.rank! % 10;
  // Buckets are bounds, not measurements at their midpoints. Prefer the
  // class estimate inside that interval and ease towards a bound outside.
  const low = [0, 0, 1.5, 3, 5.5, 13][k],
    high = [0, 1.5, 3, 5.5, 13, 99][k];
  const fit = Math.min(high, Math.max(low, base));
  const trust = origin === HISTORICAL ? 0.45 : 0.8;
  return Math.max(
    2.65,
    Math.min(
      12.4,
      Math.max(
        n >= 2 ? Math.min(n * 2.6, base) : 0,
        span(base + trust * (fit - base)),
      ),
    ),
  );
}

export function sideTypes(e: Link | undefined, forward: boolean) {
  const detail = e?.detail;
  const none = e && e.bits & (NO_WALK | UNPAVED) ? 1 : 0;
  const l = detail?.left || none,
    r = detail?.right || none;
  return forward ? [r, l] : [l, r];
}

// Lateral extent *outside* the carriageway. A path tagged as separately
// mapped must not grow a second raised pavement immediately beside it.
// Unknowns get a quiet, traversable margin, not regulatory markings.
export function margin(
  width: number,
  bits: number,
  kind: number,
  under: boolean,
) {
  if (width < 2.6) return 0.16;
  if (under) return 0.67;
  if (kind === 1 || bits & UNPAVED) return bits & BRIDGE ? 0.67 : 0.45;
  if (kind === 2) return 1.82;
  if (kind === 3) return 0.54;
  if (kind === 4) return 0.93;
  if (bits & BRIDGE) return width >= 5.4 ? 1.48 : 0.65;
  if (bits & SIDEWALK) return 1.42;
  if (width < 4.5) return 0.38;
  if (laneCount(bits) >= 2) return width >= 7 ? 1.54 : 1.38;
  return width >= 6.8 ? 0.92 : 0.56;
}

// 0 shoulder, 1 plausible urban verge, 2 recorded walk, 3 concrete,
// 4 asphalt footway, 5 paving stones. Never guess tactile strips.
export function pavingType(
  kind: number,
  bits: number,
  slab: number,
  width: number,
) {
  if (width < 2.6 || bits & UNPAVED || kind === 1 || kind === 3 || kind === 4)
    return 0;
  if (kind === 2 || slab) {
    if (slab) return [2, 4, 3, 5][slab];
    return 2;
  }
  return bits & SIDEWALK || (laneCount(bits) >= 2 && width >= 5.4) ? 1 : 0;
}
