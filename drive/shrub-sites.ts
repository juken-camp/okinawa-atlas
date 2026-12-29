import { seedAt, crownHeight } from "./canopy.ts";
import { PARK } from "./green-spaces.ts";
import type { WaysideRow } from "./tree-lines.ts";

export type Shrub = {
  x: number;
  z: number;
  d: number;
  angle: number;
  h: number;
  seed: number;
  source: "hedge" | "patch";
};

// An OSM hedge has a direction and length, but no surveyed pruning height.
// Only clip the range of cell numbers. Anchoring the spacing to the camera
// makes the entire hedge slide sideways on every neighbourhood update.
export function hedgeSites(
  rows: readonly WaysideRow[],
  ox: number,
  oz: number,
  radius: number,
) {
  const result: Shrub[] = [];
  for (const [kind, ax, az, bx, bz] of rows) {
    if (kind !== "hedge" || bx === undefined || bz === undefined) continue;
    if (
      Math.min(ax, bx) > ox + radius ||
      Math.max(ax, bx) < ox - radius ||
      Math.min(az, bz) > oz + radius ||
      Math.max(az, bz) < oz - radius
    )
      continue;
    const flip = ax > bx || (ax === bx && az > bz);
    const u = flip ? bx : ax,
      v = flip ? bz : az;
    const dx = (flip ? ax : bx) - u,
      dz = (flip ? az : bz) - v;
    const length = Math.hypot(dx, dz);
    if (length < 0.12) continue;
    const count = Math.ceil(length / 0.86),
      angle = Math.atan2(dz, dx);
    const centre = ((ox - u) * dx + (oz - v) * dz) / length ** 2;
    const a = Math.max(0, Math.floor((centre - radius / length) * count));
    const b = Math.min(count, Math.ceil((centre + radius / length) * count));
    for (let i = a; i < b; i++) {
      const t = (i + 0.5) / count;
      const X = u + t * dx,
        Z = v + t * dz,
        x = X - ox,
        z = Z - oz,
        d = x * x + z * z;
      if (d > radius ** 2) continue;
      const seed = seedAt(Math.round(X * 10), Math.round(Z * 10));
      const h =
        0.89 +
        0.14 * Math.sin(X * 0.16 + Z * 0.09) +
        0.09 * Math.sin(X * 0.073 - Z * 0.29) +
        (seed % 17) * 0.005;
      result.push({ x, z, d, seed, h, angle, source: "hedge" });
    }
  }
  return result.sort(nearestFirst);
}

function nearestFirst(a: Shrub, b: Shrub) {
  return a.d - b.d || a.seed - b.seed;
}

type Field = (x: number, z: number) => number;

// Low living edges, not new trees. Sunlit grass alone, a sports surface,
// a paved park polygon or an isolated green roof are insufficient. Require
// fine photography on the centre and adjacent pixels plus another cue.
export function parkCluster(x: number, z: number, photo: Field, crown: number) {
  const pixel = photo(x, z);
  if (pixel !== 1 && pixel !== 2 && pixel !== 3) return false;
  let agrees = 0,
    texture = 0;
  for (const [a, b] of [
    [-2.16, 0],
    [2.16, 0],
    [0, -2.16],
    [0, 2.16],
    [-1.62, 1.62],
    [1.62, -1.62],
  ]) {
    const n = photo(x + a, z + b);
    if (n === 1 || n === 2 || n === 3) agrees++;
    if (n === 2 || n === 3) texture++;
  }
  return (
    agrees >= 2 &&
    (crownHeight(crown) > 0 || (pixel !== 1 && texture >= 2 && agrees < 6))
  );
}

export function parkSites(
  ox: number,
  oz: number,
  radius: number,
  park: Field,
  plot: Field,
  land: Field,
  photo: Field,
  canopy: Field,
) {
  const out: Shrub[] = [];
  const step = 2.86;
  for (let i = Math.floor((ox - radius) / step); i * step < ox + radius; i++) {
    for (
      let j = Math.floor((oz - radius) / step);
      j * step < oz + radius;
      j++
    ) {
      const seed = seedAt(i + 847, j - 903);
      const x = (i + 0.16 + ((seed >>> 5) % 68) * 0.01) * step - ox;
      const z = (j + 0.16 + ((seed >>> 16) % 68) * 0.01) * step - oz;
      const d = x * x + z * z;
      if (d > radius ** 2) continue;
      const use = park(x, z),
        zone = plot(x, z);
      if (
        (use !== PARK && !(zone === 6 && !use)) ||
        (zone && ![1, 2, 5, 6].includes(zone))
      )
        continue;
      if (land(x, z) === 80 || !parkCluster(x, z, photo, canopy(x, z)))
        continue;
      const h = 0.34 + ((seed >>> 22) % 31) * 0.01;
      const angle = (seed % 417) * 0.37;
      out.push({ x, z, d, seed, h, angle, source: "patch" });
    }
  }
  return out.sort(nearestFirst);
}
