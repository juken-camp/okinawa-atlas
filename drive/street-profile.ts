// Sixth value in a public/lanes row, omitted on roads with no extra tags.
// Geometry is illustrative. These values never override the route planner,
// provide legal driving instructions, or invent a speed restriction.
export const BRIDGE = 1,
  ONE_WAY = 2,
  LIT = 4,
  DARK = 8,
  NO_WALK = 16;
export const UNPAVED = 256,
  SIDEWALK = 512;
export const laneCount = (bits: number) => (bits >> 5) & 7;
export const roadSpan = 16.8;

// An OSM lane count is not the surveyed edge of the carriageway. Bound
// wide-road estimates to the mesh and keep narrow streets and paths narrow.
export function crossWidth(width: number, bits: number) {
  const n = laneCount(bits);
  if (width < 2.6 || !n) return width;
  if (n === 1 && bits & ONE_WAY) return Math.min(width, 4.22);
  if (n === 1) return Math.min(width, 5);
  if (n === 2) return Math.max(width, 5.4);
  return Math.min(12.4, Math.max(width, n * 2.9 + 0.38));
}

// Offset to the nearest through lane, in scene metres. For a bidirectional
// three-lane section the assignment of the middle lane is not known.
export function laneOffset(width: number, bits: number) {
  const n = laneCount(bits);
  if (bits & ONE_WAY && (n % 2 === 1 || (!n && width < 5))) return 0;
  if (n >= 3) return width * (n === 3 ? 1 / 3 : 1 / 8);
  return Math.min(1.76, width * (n === 2 ? 0.245 : 0.21));
}
export function allowOncoming(width: number, bits: number) {
  return width >= 5 && laneCount(bits) !== 1 && !(bits & ONE_WAY);
}

export type VergeKind = "bridge" | "rural" | "narrow" | "urban" | "park";
export function vergeKind(
  width: number,
  bits: number,
  plot: number,
  forest: number,
  built: number,
): VergeKind {
  if (bits & BRIDGE) return "bridge";
  if (bits & (NO_WALK | UNPAVED) || (width < 4.5 && !(bits & SIDEWALK)))
    return "narrow";
  if (plot === 7 || plot === 6) return "park";
  if (plot === 3 || plot === 1 || plot === 5 || plot === 8 || plot === 4)
    return "rural";
  if (built < 4 && (!(bits & (LIT | SIDEWALK)) || forest)) return "rural";
  return "urban";
}

// The three rotations of the low-branched tree.glb in scenery.ts.
// Outermost vertices below 1.92 m, including prop scale variation. See
// scripts/roads/tree-clearance.mjs. Only affects illustrative street trees.
function roomForTree(
  width: number,
  bits: number,
  side: number,
  i: number,
  seed: number,
) {
  const k = (i * 113 + 341 + seed + side * 2) % 17;
  if (k % 6 !== 0) return true;
  const inward = side === 1 ? [2.52, 2.58, 1.92] : [2.16, 2.35, 2.3];
  const offset = side === 1 ? laneOffset(width, bits) : 0;
  const available = width * 0.5 + 1.43 - offset - 0.84;
  return available > inward[k / 6] + 0.04;
}

// Stable blocks of planting. Do not turn entire rural roads into a line of
// planters. No extra lamps where an unlit road is explicitly recorded.
export function vergePlan(
  kind: VergeKind,
  bits: number,
  width: number,
  side: number,
  i: number,
  seed: number,
) {
  const urban = kind === "urban";
  const quiet = kind === "rural" || kind === "narrow";
  const shifted = i + (side === 1 ? 10 : 0) + (seed % 13);
  const cycle = urban ? 18 : 23;
  const light =
    !(bits & DARK) &&
    !!(bits & LIT || urban || (kind === "park" && width > 5.8)) &&
    shifted % cycle === 0 &&
    (side === 1 || width >= 7.2);
  const bed =
    (kind === "park" || (urban && width >= 6 && !(bits & NO_WALK))) &&
    (shifted + 21) % 43 < 4 &&
    (Math.floor((shifted + 21) / 43) + seed) % 3 !== 1;
  const tree =
    !quiet &&
    kind !== "bridge" &&
    !light &&
    !bed &&
    shifted % (kind === "park" ? 6 : 10) === 3 &&
    roomForTree(width, bits, side, i, seed);
  return { light, bed, tree };
}
