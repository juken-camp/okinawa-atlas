// Directed OSM coastline. In projected tile coordinates +z is south, so
// water lies on the positive-cross side of the line. Bake the *distance*
// into the same neighbourhood as the terrain, never a separate sea plane.
// R is water side, G is proximity (zero = no coastline information).
// Optional B/A store two coverages. 10 = sand, 01 = quay, 11 = rock.
// Split them after linear filtering. A sand/quay transition is not a rock.
import { shoreRun } from "./shore-material.ts";
export type ShoreRow = [string, number, number, number?, number?];
export const shoreRange = 24;
type Tangent = { x: number; z: number };
// Only used by the moving map texture. Input pages are immutable and
// receive a new array identity whenever material data arrives.
export type CoastCache = {
  scores?: Uint32Array;
  window?: {
    dest: Uint8Array;
    rows: ShoreRow[];
    ox: number;
    oz: number;
    width: number;
  };
};

function moveWindow(
  data: Uint8Array,
  size: number,
  stride: number,
  dx: number,
  dz: number,
) {
  const l = Math.max(0, -dx),
    r = size - Math.max(0, dx);
  const t = Math.max(0, -dz),
    b = size - Math.max(0, dz);
  // Rows have to move upwards first if the camera travels south.
  for (let n = t; n < b; n++) {
    const j = dz < 0 ? b - 1 - (n - t) : n;
    const at = j * size * stride,
      src = at + (dz * size + dx) * stride;
    data.copyWithin(at + l * stride, src + l * stride, src + r * stride);
    if (l) data.fill(0, at, at + l * stride);
    if (r < size) data.fill(0, at + r * stride, at + size * stride);
  }
  data.fill(0, 0, t * size * stride);
  data.fill(0, b * size * stride);
  return { l, r, t, b };
}

export function coastField(
  dest: Uint8Array,
  size: number,
  width: number,
  rows: ShoreRow[],
  ox: number,
  oz: number,
  cache?: CoastCache,
) {
  const stride = dest.length / (size * size);
  const step = width / size;
  const l = ox - width * 0.5 + step * 0.5,
    t = oz - width * 0.5 + step * 0.5;
  const a = shoreRange;
  const start = (v: number) => Math.max(0, Math.ceil((v - a) / step));
  const end = (v: number) => Math.min(size - 1, Math.floor((v + a) / step));
  // At an acute inlet both projections can end at the same vertex.
  // The first incoming segment alone can give the wrong sign. The sum of
  // *unit* tangents treats long and short arms symmetrically.
  const joints = new Map<string, Tangent>();
  function joint(x: number, z: number, u: number, v: number) {
    const key = x + "," + z;
    let point = joints.get(key);
    if (!point) joints.set(key, (point = { x: 0, z: 0 }));
    point.x += u;
    point.z += v;
    return point;
  }
  const nearby = [];
  for (const row of rows) {
    const [k, x, z, X, Z] = row;
    if (k !== "coast" || X === undefined || Z === undefined) continue;
    const x0 = start(Math.min(x, X) - l),
      x1 = end(Math.max(x, X) - l),
      z0 = start(Math.min(z, Z) - t),
      z1 = end(Math.max(z, Z) - t);
    if (x0 > x1 || z0 > z1) continue;
    const dx = X - x,
      dz = Z - z;
    const len2 = dx * dx + dz * dz;
    if (len2 < 0.04) continue;
    const s = 1 / Math.sqrt(len2);
    nearby.push({
      x,
      z,
      x0,
      x1,
      z0,
      z1,
      dx,
      dz,
      len2,
      run: shoreRun(row),
      from: joint(x, z, dx * s, dz * s),
      to: joint(X, Z, dx * s, dz * s),
    });
  }
  if (!nearby.length) {
    if (cache) cache.window = undefined;
    dest.fill(0);
    return 0;
  }
  const last = cache?.window;
  let kept;
  // No reuse after a tile swap, a jump or a subpixel shift.
  if (
    last &&
    last.rows === rows &&
    last.dest === dest &&
    last.width === width &&
    cache?.scores?.length === size * size &&
    step === 1
  ) {
    const dx = ox - last.ox,
      dz = oz - last.oz;
    if (
      Number.isInteger(dx) &&
      Number.isInteger(dz) &&
      Math.abs(dx) < size &&
      Math.abs(dz) < size
    )
      kept = moveWindow(dest, size, stride, dx, dz);
  }
  if (!kept) dest.fill(0);
  const best =
    cache?.scores?.length === size * size
      ? cache.scores
      : new Uint32Array(size * size);
  if (cache) {
    cache.scores = best;
    cache.window = { dest, rows, ox, oz, width };
  }
  best.fill(0);
  for (const { x, z, x0, x1, z0, z1, dx, dz, len2, run, from, to } of nearby) {
    for (let j = z0; j <= z1; j++) {
      const v = t + j * step - z;
      // The incoming region has at most one strip on an overlapping
      // row. Skip it entirely when a segment is fully cached.
      let left = x0,
        right = x1;
      if (kept && j >= kept.t && j < kept.b) {
        if (kept.l) right = Math.min(right, kept.l - 1);
        else left = Math.max(left, kept.r);
      }
      for (let i = left; i <= right; i++) {
        const u = l + i * step - x;
        const f = (u * dx + v * dz) / len2;
        const c = Math.min(1, Math.max(0, f));
        const px = u - c * dx,
          pz = v - c * dz;
        const d2 = px * px + pz * pz;
        if (d2 >= a * a) continue;
        const pixel = j * size + i;
        // Compare squared distances before quantising to the 8-bit mask.
        const rank = Math.round((a * a - d2) * 65536) * 8;
        if (rank + 7 <= best[pixel]) continue;
        const code = run
          ? run.charCodeAt(
              Math.min(run.length - 1, Math.floor(c * run.length)),
            ) - 48
          : 0;
        const face =
          code === 2 ? 3 : code === 3 || code === 6 ? 2 : code ? 1 : 0;
        const vtx = f <= 0 ? from : f >= 1 ? to : null;
        const cross = vtx ? vtx.x * pz - vtx.z * px : dx * v - dz * u;
        // A finish cannot change which side wins an equal-distance tie.
        const score = rank + (cross > 0 ? 4 : 0) + face;
        if (score <= best[pixel]) continue;
        best[pixel] = score;
        const index = pixel * stride;
        dest[index] = cross > 0 ? 255 : 0;
        dest[index + 1] = Math.round(255 * (1 - Math.sqrt(d2) / a));
        if (stride === 4) {
          dest[index + 2] = face & 1 ? 255 : 0;
          dest[index + 3] = face & 2 ? 255 : 0;
        }
      }
    }
  }
  return nearby.length;
}
function cell(size: number, width: number, x: number, z: number) {
  const i = Math.floor(size * (x / width + 0.5)),
    j = Math.floor(size * (z / width + 0.5));
  return i < 0 || j < 0 || i >= size || j >= size ? -1 : j * size + i;
}
export function seaAt(
  data: Uint8Array,
  size: number,
  width: number,
  x: number,
  z: number,
) {
  const k = cell(size, width, x, z) * (data.length / (size * size));
  return k >= 0 && data[k] === 255 && data[k + 1] > 0;
}

// Avoid inferred lawn and scrub on the narrow strip facing the water.
// Never infer that the whole bank, or any mapped tree, is absent.
export function exposedAt(
  data: Uint8Array,
  size: number,
  width: number,
  x: number,
  z: number,
) {
  const k = cell(size, width, x, z) * 4;
  if (k < 0 || data.length !== 4 * size * size || !(data[k + 2] || data[k + 3]))
    return false;
  const distance = (1 - data[k + 1] / 255) * shoreRange;
  return distance < (data[k + 3] ? (data[k + 2] ? 4 : 10) : 7);
}
