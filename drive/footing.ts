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
  const ease = (t: number) => t * t * (3 - 2 * t);
  // Advance the free shoe a full stride in world space. The old cosine
  // in body space still travelled at body speed on impact. Match zero
  // ground speed at both ends, then subtract the pelvis's translation.
  const u = Math.max(0, 2 * q - 1);
  const arch = u * (1 - u);
  const progress = ease(u) + 5 * arch ** 3 * (2 * u - 1);
  const z = 0.285 + 1.14 * (progress - q);
  // Clear the trailing toe early, then ease the leading heel down.
  const swing = Math.sin(Math.PI * u);
  const lead = Math.sin(2 * Math.PI * u);
  const lift = (0.056 + 0.02 * lead) * swing * swing + 0.01 * lead * lead;
  const wave = (t: number, span: number) => Math.max(0, 1 - Math.abs(t) / span);
  const roll =
    0.14 * ease(q < 0.5 ? wave(q, 0.125) : wave(1 - q, 0.2)) -
    0.465 * ease(wave(q - 0.58, 0.205));
  return { z, lift, roll };
}

// Find the actual sole in the exported mesh. This is done once per pose,
// never in the frame loop.
export function plant(
  base: Float32Array,
  pose: Float32Array,
  side: number,
  roll: number,
  lift: number,
  flat: number,
): Sole {
  const sin = Math.sin(roll),
    cos = Math.cos(roll),
    flatS = Math.sin(flat),
    flatC = Math.cos(flat),
    midS = Math.sin((flat + roll) / 2),
    midC = Math.cos((flat + roll) / 2);
  let floor = Infinity,
    flatFloor = Infinity,
    midFloor = Infinity;
  for (let j = 0; j < pose.length; j += 3) {
    const y = base[j + 1];
    if (base[j] * side <= 0 || y >= 0.055) continue;
    const z = base[j + 2];
    floor = Math.min(floor, cos * y + sin * z);
    flatFloor = Math.min(flatFloor, flatC * y + flatS * z);
    midFloor = Math.min(midFloor, midC * y + midS * z);
  }
  if (!Number.isFinite(floor)) return { x: side * 0.095, z: 0.078, lift };
  // At the lowest point dz/d(roll) = -y. Integrate its opposite over
  // the arc, so the pivot follows the sole from heel to toe without
  // switching abruptly between two fixed pivots.
  const drift = ((roll - flat) * (flatFloor + 4 * midFloor + floor)) / 6;
  let x = 0,
    z = 0,
    weight = 0;
  for (let j = 0; j < pose.length; j += 3) {
    const y = base[j + 1];
    if (base[j] * side <= 0 || y >= 0.43) continue;
    const depth = base[j + 2];
    const f = Math.min(1, (0.43 - y) / 0.31);
    const bend = f * f * (3 - 2 * f);
    pose[j + 1] += bend * ((cos - 1) * y + sin * depth + lift - floor);
    pose[j + 2] += bend * ((cos - 1) * depth - sin * y + drift);
    if (y >= 0.055) continue;
    const w = 1 / (1 + ((pose[j + 1] - lift) / 0.012) ** 2);
    x += pose[j] * w;
    z += pose[j + 2] * w;
    weight += w;
  }
  return { x: x / weight, z: z / weight, lift };
}
