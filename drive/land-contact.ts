// The street view uses a non-uniform triangle grid, refined around the eye.
// The gridded DEM and the nearest grade are good fallbacks, but neither
// describes what is actually visible at the base of a shrub on a slope.
import { PlaneGeometry, type BufferGeometry } from "three";

export type LandLevel = (xM: number, zM: number) => number | undefined;

function interval(axis: Float64Array, q: number) {
  let low = 0,
    high = axis.length - 1;
  if (!(q >= axis[0] && q <= axis[high])) return -1;
  while (high - low > 1) {
    const i = (low + high) >>> 1;
    if (q < axis[i]) high = i;
    else low = i;
  }
  return low;
}
function increasing(axis: Float64Array) {
  return axis.every((n, i) => Number.isFinite(n) && (!i || n > axis[i - 1]));
}

// Register before terrainView packs the visible strips. Keep only a read
// view of the vertex heights. The working draw index changes on every turn.
export function readLand(
  grid: BufferGeometry,
  left: number,
  top: number,
): LandLevel | undefined {
  if (!(grid instanceof PlaneGeometry)) return;
  const { widthSegments: w, heightSegments: h } = grid.parameters;
  const n = w + 1,
    positions = grid.getAttribute("position");
  if (!positions || !w || !h || positions.count !== n * (h + 1)) return;
  // A visibility pass can reorder *cells* before this call. The starting
  // cell need not be the one in the north-west corner of the grid.
  const first = grid.index?.getX(0) ?? -1;
  const expected = [0, n, 1, n, n + 1, 1];
  if (
    !grid.index ||
    grid.index.count !== w * h * 6 ||
    first < 0 ||
    first % n >= w ||
    first >= h * n ||
    !expected.every((i, j) => grid.index!.getX(j) === first + i)
  )
    return;
  const xs = Float64Array.from(
    { length: n },
    (_, i) => (left + positions.getX(i)) * 69,
  );
  const zs = Float64Array.from(
    { length: h + 1 },
    (_, j) => (top + positions.getZ(j * n)) * 69,
  );
  if (!increasing(xs) || !increasing(zs)) return;

  return (x, z) => {
    const i = interval(xs, x),
      j = interval(zs, z);
    if (i < 0 || j < 0) return;
    const u = (x - xs[i]) / (xs[i + 1] - xs[i]);
    const v = (z - zs[j]) / (zs[j + 1] - zs[j]);
    const k = j * n + i;
    const b = positions.getY(k + n),
      d = positions.getY(k + 1);
    // Three's diagonal joins the bottom left and top right. Bilinear
    // filtering here would leave plants suspended above a cut bank.
    const y =
      u + v <= 1
        ? (1 - u - v) * positions.getY(k) + u * d + v * b
        : (u + v - 1) * positions.getY(k + n + 1) + (1 - u) * b + (1 - v) * d;
    if (Number.isFinite(y)) return y * 69;
  };
}
