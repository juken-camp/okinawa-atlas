import type { Object3D } from "three";

// Local metres of the free-walk observer. Only rendered horizontal boundaries
// are considered. This makes it easier to pass a wall at an angle without
// implying that the adjacent land is publicly accessible.
export type Barrier = readonly [number, number, number, number];
export const radius = 35;
const shoulder = 0.43;

export function localBarriers(
  scene: Object3D,
  x: number,
  z: number,
  metres = 69,
) {
  const nearby: Barrier[] = [];
  scene.traverseVisible((obj) => {
    const walls: number[] | undefined = obj.userData.walkWalls;
    if (!walls) return;
    for (let i = 0; i + 3 < walls.length; i += 4) {
      const ax = (walls[i] - x) * metres,
        az = (walls[i + 1] - z) * metres,
        bx = (walls[i + 2] - x) * metres,
        bz = (walls[i + 3] - z) * metres;
      if (
        Math.min(ax, bx) > radius + 1 ||
        Math.min(az, bz) > radius + 1 ||
        Math.max(ax, bx) < -radius - 1 ||
        Math.max(az, bz) < -radius - 1
      )
        continue;
      nearby.push([ax, az, bx - ax, bz - az]);
    }
  });
  return nearby;
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const nearest = (x: number, z: number, u: number, v: number) =>
  clamp((x * u + z * v) / (u * u + v * v || 1));

// Smoothly slip along a facade rather than stopping the instant a diagonal
// touches it. The projection uses the normal to the closest point on a
// finite segment, including its round end caps and isolated trunks.
export function walkStep(
  walls: readonly Barrier[],
  x: number,
  z: number,
  dx: number,
  dz: number,
) {
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.13));
  let path = 0,
    edge = false,
    blocked = false;
  for (let i = 0; i < n; i++) {
    let a = x + dx / n,
      b = z + dz / n;
    const length = Math.hypot(a, b);
    if (length > radius) {
      edge = true;
      a *= radius / length;
      b *= radius / length;
    }
    for (let j = 0; j < 3; j++) {
      let clear = true;
      for (const [ox, oz, u, v] of walls) {
        const t = nearest(a - ox, b - oz, u, v);
        const nx = a - ox - u * t,
          nz = b - oz - v * t;
        const r2 = nx * nx + nz * nz;
        if (r2 >= shoulder * shoulder - 1e-8) continue;
        const before = nearest(x - ox, z - oz, u, v);
        const px = x - ox - u * before,
          pz = z - oz - v * before;
        const r = Math.hypot(px, pz);
        // A model can load around a paused camera. Permit retreat even
        // when the camera was already inside its clearance envelope.
        if (r2 >= r * r - 1e-9 && nx * px + nz * pz >= 0) continue;
        clear = false;
        if (r < 1e-6) {
          a = x;
          b = z;
          break;
        }
        const amount = Math.min(shoulder, r) - (nx * px + nz * pz) / r;
        a += (px * amount) / r;
        b += (pz * amount) / r;
      }
      if (clear) break;
      if (j === 2 || a * a + b * b > radius * radius + 1e-6) {
        a = x;
        b = z;
        break;
      }
    }
    const actual = Math.hypot(a - x, b - z);
    if (actual < 1e-5 && !edge) blocked = true;
    path += actual;
    x = a;
    z = b;
  }
  return { x, z, path, edge, blocked };
}
