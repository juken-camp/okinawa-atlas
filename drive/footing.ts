import type { BufferGeometry, Matrix4 } from "three";

// Local tangent of the rendered surface under a foot, not a measured grade.
// Keeping the leg basis in metres avoids pitch changes with the scene scale.
export type Footing = { y: number; slopeX: number; slopeZ: number };

// Read the public station pairs. On a turn, the grade under an offset
// walker can differ from the height sampled at the centre of the street.
// Do not snap to the deck of a different level or to a distant crossing.
export function supportSurface(
  surface: BufferGeometry,
  fraction: number,
  x: number,
  z: number,
  deck: number,
  metres: number,
): Footing | undefined {
  const pos = surface.getAttribute("position");
  const faces = surface.index;
  if (!pos || !faces || pos.count < 4) return;
  const n = pos.count / 2 - 1;
  const row = Math.floor(Math.max(0, Math.min(1, fraction)) * n);
  const end = Math.min(faces.count, 6 * Math.min(n, row + 5));
  let y = -Infinity,
    slopeX = 0,
    slopeZ = 0;
  // Limited footprint in the station direction. Use the upper face of
  // overlapping triangles on an inside corner. Keep only walkable grades.
  for (let i = Math.max(0, row - 4) * 6; i < end; i += 3) {
    const a = faces.getX(i),
      b = faces.getX(i + 1),
      c = faces.getX(i + 2);
    const ax = pos.getX(a) * metres,
      az = pos.getZ(a) * metres,
      bx = pos.getX(b) * metres - ax,
      bz = pos.getZ(b) * metres - az,
      cx = pos.getX(c) * metres - ax,
      cz = pos.getZ(c) * metres - az;
    const det = bx * cz - bz * cx;
    if (Math.abs(det) < 1e-5) continue;
    const u = ((x - ax) * cz - (z - az) * cx) / det;
    if (u < -0.0001 || u > 1.0001) continue;
    const v = ((z - az) * bx - (x - ax) * bz) / det;
    if (v < -0.0001 || v + u > 1.0001) continue;
    const ay = pos.getY(a) * metres,
      by = pos.getY(b) * metres - ay,
      cy = pos.getY(c) * metres - ay;
    const h = ay + u * by + v * cy;
    if (h <= y || Math.abs(h - deck) > 0.22) continue;
    const gx = (by * cz - cy * bz) / det,
      gz = (cy * bx - by * cx) / det;
    if (gx * gx + gz * gz > 0.23 * 0.23) continue;
    y = h;
    slopeX = gx;
    slopeZ = gz;
  }
  return Number.isFinite(y) ? { y, slopeX, slopeZ } : undefined;
}

// Transform feet and their contact ellipses in the same plane, keeping a
// standing person's vertical axis upright rather than tilting the head.
export function stand(actor: Matrix4, slopeX: number, slopeZ: number) {
  const a = actor.elements;
  a[1] = a[0] * slopeX + a[2] * slopeZ;
  a[9] = a[8] * slopeX + a[10] * slopeZ;
}

export type Sole = { x: number; z: number; lift: number };
export function stridePose(q: number) {
  const step = 2 * Math.PI * (q - 0.5);
  const swing = q < 0.5 ? 0 : Math.sin(step);
  const z = 0.285 * (q < 0.5 ? 1 - q * 4 : -Math.cos(step));
  // Contact begins at the heel. The heel rises just before the toes
  // release, then the toe clears the ground on the return stroke.
  const wave = (t: number, span: number) => Math.max(0, 1 - Math.abs(t) / span);
  const ease = (t: number) => t * t * (3 - 2 * t);
  const roll =
    0.14 * ease(wave(Math.min(q, 1 - q), 0.125)) -
    0.38 * ease(wave(q - 0.58, 0.205));
  return { z, lift: 0.069 * swing * swing, roll };
}

// Find the actual sole in the exported mesh. The four shoes have different
// heel shapes. This is done once per pose, never in the frame loop.
export function plant(
  base: Float32Array,
  pose: Float32Array,
  side: number,
  roll: number,
  lift: number,
): Sole {
  const pivot = roll > 0 ? -0.025 : 0.2;
  const sin = Math.sin(roll),
    cos = Math.cos(roll);
  let floor = Infinity;
  for (let j = 0; j < pose.length; j += 3) {
    const y = base[j + 1];
    if (base[j] * side <= 0 || y >= 0.43) continue;
    const z = base[j + 2] - pivot;
    const f = Math.min(1, (0.43 - y) / 0.31);
    const bend = f * f * (3 - 2 * f);
    pose[j + 1] += bend * ((cos - 1) * y + sin * z);
    pose[j + 2] += bend * ((cos - 1) * z - sin * y);
    if (y < 0.055) floor = Math.min(floor, pose[j + 1]);
  }
  if (!Number.isFinite(floor)) return { x: side * 0.095, z: 0.078, lift };
  let x = 0,
    z = 0,
    weight = 0;
  for (let j = 0; j < pose.length; j += 3) {
    const y = base[j + 1];
    if (base[j] * side <= 0 || y >= 0.43) continue;
    const f = Math.min(1, (0.43 - y) / 0.31);
    pose[j + 1] += (lift - floor) * f * f * (3 - 2 * f);
    if (y > 0.055) continue;
    const w = 1 / (1 + ((pose[j + 1] - lift) / 0.012) ** 2);
    x += pose[j] * w;
    z += pose[j + 2] * w;
    weight += w;
  }
  return { x: x / weight, z: z / weight, lift };
}
