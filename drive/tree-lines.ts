import { crownHeight, seedAt } from "./canopy.ts";

export type WaysideRow = [string, number, number, number?, number?];
export type StreetTree = {
  x: number;
  z: number;
  d: number;
  seed: number;
  point: boolean;
};

// The OSM file is ordered by object ID, not by distance. Using it as the
// draw list used to exhaust all 12 instances on trees behind the traveller.
// Retain the source coordinates of individual trees. For natural=tree_row
// only the line is known. Sample the *whole* segment with a phase independent
// of tile load order and of the moving window, never just its clipped tail.
export function treeLines(
  rows: readonly WaysideRow[],
  ox: number,
  oz: number,
  radius: number,
): StreetTree[] {
  const points: StreetTree[] = [];
  const segments: StreetTree[] = [];
  function offer(u: number, v: number, point: boolean) {
    const x = u - ox,
      z = v - oz,
      d = x * x + z * z;
    if (d > radius * radius) return;
    const seed = seedAt(Math.round(u * 10), Math.round(v * 10));
    (point ? points : segments).push({ x, z, d, seed, point });
  }
  for (const [kind, ax, az, bx, bz] of rows) {
    if (kind === "tree") {
      offer(ax, az, true);
      continue;
    }
    if (kind !== "grove" || bx === undefined || bz === undefined) continue;
    if (
      Math.max(ax, bx) < ox - radius ||
      Math.min(ax, bx) > ox + radius ||
      Math.max(az, bz) < oz - radius ||
      Math.min(az, bz) > oz + radius
    )
      continue;
    const reverse = ax > bx || (ax === bx && az > bz);
    const u = reverse ? bx : ax,
      v = reverse ? bz : az;
    const dx = (reverse ? ax : bx) - u,
      dz = (reverse ? az : bz) - v;
    const length = Math.hypot(dx, dz);
    if (length < 0.5) continue;
    const n = Math.max(1, Math.round(length / 6.7));
    const mid = ((ox - u) * dx + (oz - v) * dz) / (length * length);
    const start = Math.max(0, Math.floor(n * (mid - radius / length)));
    const end = Math.min(n, Math.ceil(n * (mid + radius / length)));
    for (let k = start; k < end; k++) {
      const t = (k + 0.5) / n;
      offer(u + t * dx, v + t * dz, false);
    }
  }
  // Adjacent tiles and short splits of the same tree row can describe
  // the same crown twice. Give actual tree nodes priority over interpolations.
  const keep: StreetTree[] = [];
  const stable = (a: StreetTree, b: StreetTree) =>
    a.seed - b.seed || a.x - b.x || a.z - b.z;
  for (const t of points.sort(stable).concat(segments.sort(stable))) {
    const limit = t.point ? 0.6 : 2.35;
    if (!keep.some((p) => (p.x - t.x) ** 2 + (p.z - t.z) ** 2 < limit ** 2))
      keep.push(t);
  }
  return keep.sort((a, b) => a.d - b.d || stable(a, b));
}

// The CHM is a neighbourhood estimate. Avoid transferring the height of a
// different, tall tree in the same cell to a clipped street planting.
export function avenueHeight(code: number, seed: number) {
  const estimated = crownHeight(code);
  const typical = 4.55 + ((seed >>> 11) % 104) * 0.019;
  return estimated
    ? typical * 0.36 + Math.min(10.4, Math.max(2.7, estimated)) * 0.64
    : typical;
}

// Clearance is continuous, even when the closest route vertex is well away
// from a trunk. A pedestrian may be walking several metres off the centreline.
// No need to query or adjust the routing network to respect both paths.
type Corridor = { x: number; z: number; w: number; eyeX: number; eyeZ: number };
export function plantingClearance(line: readonly Corridor[]) {
  function separates(
    x: number,
    z: number,
    a: number,
    b: number,
    u: number,
    v: number,
    r: number,
  ) {
    const dx = u - a,
      dz = v - b;
    const t = Math.max(
      0,
      Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz || 1)),
    );
    return (x - a - t * dx) ** 2 + (z - b - t * dz) ** 2 > r * r;
  }
  return (x: number, z: number, edge: number, eye: number) => {
    let a = line[0];
    for (const b of line) {
      const r = Math.max(a.w, b.w) * 0.5 + edge;
      if (
        !separates(x, z, a.x, a.z, b.x, b.z, r) ||
        !separates(x, z, a.eyeX, a.eyeZ, b.eyeX, b.eyeZ, eye)
      )
        return false;
      a = b;
    }
    return true;
  };
}
