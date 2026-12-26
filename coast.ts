// Directed OSM coastline. In projected tile coordinates +z is south, so
// water lies on the positive-cross side of the line. Bake the *distance*
// into the same neighbourhood as the terrain, never a separate sea plane.
// R is water side, G is proximity (zero = no coastline information).
export type ShoreRow = [string, number, number, number?, number?];
export const shoreRange = 24;
export function coastField(
  dest: Uint8Array,
  size: number,
  width: number,
  rows: ShoreRow[],
  ox: number,
  oz: number,
) {
  dest.fill(0);
  const step = width / size;
  const l = ox - width * 0.5 + step * 0.5,
    t = oz - width * 0.5 + step * 0.5;
  const a = shoreRange;
  const start = (v: number) => Math.max(0, Math.ceil((v - a) / step));
  const end = (v: number) => Math.min(size - 1, Math.floor((v + a) / step));
  let count = 0;
  for (const [k, x, z, X, Z] of rows) {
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
    count++;
    for (let j = z0; j <= z1; j++) {
      const v = t + j * step - z;
      for (let i = x0; i <= x1; i++) {
        const u = l + i * step - x;
        const f = (u * dx + v * dz) / len2;
        const c = Math.min(1, Math.max(0, f));
        const d2 = (u - c * dx) ** 2 + (v - c * dz) ** 2;
        if (d2 >= a * a) continue;
        const index = (j * size + i) * 2;
        const proximity = Math.round(255 * (1 - Math.sqrt(d2) / a));
        if (proximity <= dest[index + 1]) continue;
        dest[index] = dx * v > dz * u ? 255 : 0;
        dest[index + 1] = proximity;
      }
    }
  }
  return count;
}
export function seaAt(
  data: Uint8Array,
  size: number,
  width: number,
  x: number,
  z: number,
) {
  const i = Math.floor(size * (x / width + 0.5)),
    j = Math.floor(size * (z / width + 0.5));
  if (i < 0 || j < 0 || i >= size || j >= size) return false;
  const k = (j * size + i) * 2;
  return data[k] === 255 && data[k + 1] > 0;
}
