// All positions in scene metres. Read the current wall texture's CPU
// storage only, with one pair of vec4s per edge (at most 6144 pairs).
export type SoundPoint = { x: number; y: number; z: number };
export type SoundWalls = {
  readonly origin: SoundPoint;
  readonly faces: Float32Array;
};

function fade(value: number) {
  const x = Math.max(0, Math.min(1, value));
  return x * x * (3 - 2 * x);
}

// The packed id comes from gallery-plan and structure-use. The gain
// differences are estimates. In particular an open carport has no wall.
function solidity(id: number) {
  if (id === -7) return 0;
  if (id === -1) return 0.33; // film greenhouse
  if (id === -8) return 0.54; // open parking decks
  return 1;
}

function reflectivity(id: number) {
  if (id < 0) return solidity(id);
  if (id >= 2097152) return 0.72; // gallery
  const layout = id >>> 18;
  if (layout === 6) return 0.64; // louvres
  if (layout === 3 || layout === 5) return 1; // glass or blank wall
  return 0.86;
}

function coverage(height: number, eave: number) {
  if (height <= -0.22 || height >= eave) return 0;
  return fade((eave - height) / 1.25) * fade((height + 0.22) / 0.5);
}

// Intersect a finite, two-sided vertical wall and a finite sound path.
// For a bounce, both legs have the same XZ projection. Check the height
// of each leg here so even a low obstacle can interrupt the return.
function intersect(
  faces: Float32Array, i: number,
  x: number, y: number, z: number,
  dx: number, dy: number, dz: number,
  bounce: boolean,
) {
  const ax = faces[i] - x, az = faces[i + 1] - z;
  const ux = faces[i + 2], uz = faces[i + 3];
  const det = dx * uz - dz * ux;
  if (Math.abs(det) < 1e-6) return 0;
  const t = (ax * uz - az * ux) / det;
  if (t <= 0.001 || t >= 0.999) return 0;
  const u = (ax * dz - az * dx) / det;
  if (u < -0.00001 || u > 1.00001) return 0;
  const base = y - faces[i + 4], eave = faces[i + 5];
  let shade = coverage(base + dy * t, eave);
  if (bounce)
    shade = Math.max(shade, coverage(base + dy * (2 - t), eave));
  return shade * solidity(faces[i + 7]);
}

function blockedRay(
  faces: Float32Array,
  x: number, y: number, z: number,
  dx: number, dy: number, dz: number,
  bounce = false, spread = 0,
) {
  // A source has a single narrow bounding box for all three rays.
  const bx = -dz * spread, bz = dx * spread;
  const minX = x + Math.min(0, dx - Math.abs(bx));
  const maxX = x + Math.max(0, dx + Math.abs(bx));
  const minZ = z + Math.min(0, dz - Math.abs(bz));
  const maxZ = z + Math.max(0, dz + Math.abs(bz));
  let mid = 0, left = 0, right = 0;
  for (let i = 0; i < faces.length; i += 8) {
    const a = faces[i], b = faces[i + 1];
    if ((a < minX && a + faces[i + 2] < minX) ||
        (a > maxX && a + faces[i + 2] > maxX) ||
        (b < minZ && b + faces[i + 3] < minZ) ||
        (b > maxZ && b + faces[i + 3] > maxZ)) continue;
    if (mid < 1)
      mid = Math.max(mid, intersect(faces, i, x, y, z, dx, dy, dz, bounce));
    if (spread) {
      if (left < 1) left = Math.max(left,
        intersect(faces, i, x, y, z, dx + bx, dy, dz + bz, false));
      if (right < 1) right = Math.max(right,
        intersect(faces, i, x, y, z, dx - bx, dy, dz - bz, false));
      if (left < 1 || right < 1) continue;
    }
    if (mid === 1) break;
  }
  return spread ? mid * 0.46 + (left + right) * 0.27 : mid;
}

// A car and a stretch of beach have width. Sample both sides and the
// centre, so a building corner can screen only part of the source.
export function acousticScreen(
  walls: SoundWalls | undefined,
  ear: SoundPoint,
  source: Pick<SoundPoint, "x" | "z">,
  sourceY: number,
  width: number,
) {
  if (!walls) return 0;
  const { faces, origin } = walls;
  if (!faces.length) return 0;
  const x = ear.x - origin.x, y = ear.y - origin.y, z = ear.z - origin.z;
  const dx = source.x - ear.x, dy = sourceY - ear.y, dz = source.z - ear.z;
  const m = Math.sqrt(dx * dx + dz * dz);
  if (m < 0.4) return 0;
  const spread = Math.max(0, Math.min(0.28, 0.5 * width / m));
  return blockedRay(faces, x, y, z, dx, dy, dz, false, spread);
}

export const speedOfSound = 343;
// Half of the extra travel relative to the direct path, in metres.
// Fixed delays avoid pitch bends during motion, seeks or fast playback.
export const echoMetres = [0.6, 2.2, 4.7, 8, 13.4] as const;

export function streetReturns() {
  // A mixer owns its workspace. Select by strength, independently of
  // head rotation, with a fixed bound on secondary visibility checks.
  const hits = Array.from({ length: 4 }, () => ({
    level: 0, u: 0, v: 0, distance: 0, hardness: 0,
  }));
  const taps = echoMetres.map(() => ({ level: 0, pan: 0 }));
  let cutoff = 0;

  function send(index: number, energy: number, pan: number) {
    taps[index].level += energy;
    taps[index].pan += pan * energy;
  }

  function update(
    walls: SoundWalls | undefined,
    ear: SoundPoint,
    yaw: number,
    walk: boolean,
  ) {
    cutoff = 0;
    for (const tap of taps) tap.level = tap.pan = 0;
    if (!walls) return false;
    const { faces, origin } = walls;
    if (!faces.length) return false;
    const x = ear.x - origin.x, y = ear.y - origin.y, z = ear.z - origin.z;
    // The step or tread sits below the listener. Its image across a
    // vertical wall meets that wall halfway up the direct path.
    const halfDrop = (walk ? 1.55 : 1.3) / 2;
    for (const hit of hits) hit.level = 0;
    for (let i = 0; i < faces.length; i += 8) {
      const h = y - halfDrop - faces[i + 4];
      const headroom = faces[i + 5] - h;
      if (h <= -0.16 || headroom <= 0) continue;
      const ax = faces[i] - x, az = faces[i + 1] - z;
      const dx = faces[i + 2], dz = faces[i + 3];
      // Same outward normal as the mirror. Ignore the back of a house.
      if ((ax * dz - az * dx) * faces[i + 6] > 0) continue;
      const lengthSq = dx * dx + dz * dz;
      if (lengthSq < 0.36) continue;
      const t = -(ax * dx + az * dz) / lengthSq;
      if (t <= 0 || t >= 1) continue;
      const u = ax + t * dx, v = az + t * dz;
      const r2 = u * u + v * v;
      if (r2 >= 14 * 14 || r2 <= 0.25 * 0.25) continue;
      const distance = Math.sqrt(r2);
      const hardness = reflectivity(faces[i + 7]);
      const level = hardness *
        fade((distance - 0.25) / 0.45) *
        (1 - fade((distance - 6) / 8)) *
        fade(Math.min(t, 1 - t) * Math.sqrt(lengthSq) / 0.8) *
        fade(Math.min(h + 0.16, headroom) / 0.55) *
        (walk ? 0.26 : 0.2) / (1 + 0.33 * distance);
      let weakest = hits[0];
      for (let k = 1; k < hits.length; k++)
        if (hits[k].level < weakest.level) weakest = hits[k];
      if (level <= weakest.level) continue;
      weakest.u = u;
      weakest.v = v;
      weakest.distance = distance;
      weakest.level = level;
      weakest.hardness = hardness;
    }

    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    let energy = 0;
    for (const { u, v, distance, level, hardness } of hits) {
      if (!level) continue;
      const shade = blockedRay(faces, x, y, z, u, -halfDrop, v, true);
      if (shade === 1) continue;
      const power = (level * (1 - shade)) ** 2;
      const pan = 0.83 * (u * rx + v * rz) / distance;
      const path = Math.sqrt(distance ** 2 + halfDrop ** 2) - halfDrop;
      // Split energy between adjacent delays. The energy centroid
      // follows the path length, even when a second facade is nearby.
      let index = 0;
      while (index + 1 < echoMetres.length && echoMetres[index + 1] <= path)
        index++;
      const low = echoMetres[index], high = echoMetres[index + 1];
      const fraction = high === undefined ? 0 : Math.max(0, (path - low) / (high - low));
      if (fraction) send(index + 1, power * fraction, pan);
      send(index, power * (1 - fraction), pan);
      // One filter shared by all delays. Strong returns from hard walls
      // preserve more treble than those from louvres or film.
      cutoff += power * (820 + 3100 * hardness ** 2);
      energy += power;
    }
    if (energy) cutoff /= energy;
    for (const tap of taps) {
      if (!tap.level) continue;
      tap.pan /= tap.level;
      tap.level = Math.sqrt(tap.level);
    }
    return energy > 0;
  }
  return { update, taps, get cutoff() { return cutoff; } };
}
