import type { BufferGeometry } from "three";
import { supportSurface } from "./footing.ts";
import { walkLift } from "./walk-height.ts";

const M = 69;
type Species = "leaf" | "fig" | "palm";

// Base envelope, not a botanical survey. Both imported meshes were measured
// at the lowest 18 cm using a 5.30 m specimen in Blender. Include the largest
// anisotropic trunk scale and the concrete lip outside the exposed roots.
export function treeSize(kind: Species, size: number) {
  const radius =
    kind === "palm"
      ? 0.26 * size * 1.15
      : (((kind === "leaf" ? 0.531 : 0.618) * size) / 5.3) * 1.115;
  const w = Math.max(0.53, radius / 0.84 + 0.023);
  const d = Math.max(0.77, w * 1.16);
  // Preserve a clear strip next to the kerb, including tactile paving.
  return { radius, w, d, setback: w + 0.98 };
}

export type TreeSite = {
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  slopeX: number;
  slopeZ: number;
};

// Read the actual support triangles and reject uneven, folded or interrupted
// surfaces. All distances here are metres except x/y/z of the scene.
export function treeSite(
  g: BufferGeometry,
  station: number,
  length: number,
  cx: number,
  cz: number,
  sx: number,
  sz: number,
  side: number,
  width: number,
  deck: number,
  dim: ReturnType<typeof treeSize>,
  occupied: (x: number, z: number) => boolean,
): TreeSite | undefined {
  if (
    width < 4.5 ||
    !(length > 0) ||
    station < dim.d ||
    station + dim.d > length
  )
    return;
  const { w, d, setback } = dim;
  const lateral = width * 0.5 + setback;
  const x = cx + (sx * lateral) / M,
    z = cz + (sz * lateral) / M;
  if (occupied(x, z) || g.userData.nearLane?.(x, z, w)) return;
  const centre = supportSurface(g, station / length, x * M, z * M, deck * M, M);
  if (!centre) return;
  const lift = walkLift(g, station, side * lateral);
  const { slopeX, slopeZ } = centre;
  // Screen the outer and inner limits as well. Keep the low soil inside
  // its 24 mm allowance and avoid planting a ring across a dropped curb.
  for (const a of [-w, w]) {
    for (const b of [-d, d]) {
      const u = sx * a - sz * b,
        v = sz * a + sx * b;
      const px = x + u / M,
        pz = z + v / M;
      if (occupied(px, pz) || g.userData.nearLane?.(px, pz, 0.04)) return;
      const at = station + b * side;
      const q = supportSurface(g, at / length, px * M, pz * M, deck * M, M);
      if (
        !q ||
        Math.abs(q.y - centre.y - slopeX * u - slopeZ * v) > 0.019 ||
        Math.abs(walkLift(g, at, side * (lateral + a)) - lift) > 0.015
      )
        return;
    }
  }
  return { x, y: (centre.y + lift) / M, z, w, d, slopeX, slopeZ };
}
