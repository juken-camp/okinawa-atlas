// Only use this test at a local maximum in the independent 1 m canopy
// height model. It is not a general tree classifier or a terrain mask.
import { photoCover } from "../drive/cover.ts";
const ring = [16, 17, 18, 23, 25, 30, 31, 32];
const next = [8, 9, 10, 11, 12, 15, 19, 22, 26, 29, 33, 36, 37, 38, 39, 40];
function shaded(data, k, pale = false) {
  const i = k * 4,
    r = data[i],
    g = data[i + 1],
    b = data[i + 2];
  // Shaded foliage often has G and B very close in the aerial mosaics.
  // Exclude blue water, black, near-neutral asphalt and strong cyan roofs.
  return (
    data[i + 3] === 255 &&
    g >= 36 &&
    g < 172 &&
    g >= r + (pale ? 4 : 7) &&
    g - r < 58 &&
    g >= b - (pale ? 10 : 9) &&
    2 * g - r - b >= (pale ? 6 : 9)
  );
}
// In some older photographs the blue channel slightly exceeds the
// green even on the shaded side of a tree. Accept a more muted hue
// *only* in a textured, coherent patch. Trim one extreme on each end:
// a single dark crack or bright line cannot supply the contrast.
// This signal will be rejected on campuses regardless of tree height.
function paleCrown(data) {
  if (!shaded(data, 24, true)) return 0;
  const near = ring.filter((k) => shaded(data, k, true)).length;
  if (near < 5) return 0;
  const levels = [24, ...ring, ...next]
    .filter((k) => shaded(data, k, true))
    .map((k) => data[k * 4 + 1])
    .sort((a, b) => a - b);
  return levels.length >= 16 && levels[levels.length - 2] - levels[1] >= 18
    ? 64 + near
    : 0;
}
// Store the strength of the photo signal and its local support. Require
// texture on *green* pixels, not just on the boundary of a court and tarmac.
export function evidence(data) {
  if (data.length !== 196 || data[99] !== 255) return 0;
  const mask = photoCover(data, 7);
  const colour = (k) => mask[k] > 0 && mask[k] < 4;
  const strong = colour(24);
  if (!strong && !shaded(data, 24)) return paleCrown(data);
  let lo = 255,
    hi = 0,
    n = 0,
    core = 0;
  const near = ring.filter(colour).length;
  for (const k of [24, ...ring, ...next]) {
    if (!shaded(data, k) && !colour(k)) continue;
    const g = data[k * 4 + 1];
    lo = Math.min(lo, g);
    hi = Math.max(hi, g);
    n++;
    if (k !== 24 && ring.includes(k)) core++;
  }
  if (hi - lo < 12 || n < 5) return paleCrown(data);
  if (strong && near > 0) return mask[24] * 16 + near;
  // A weak, possibly shifted signal is only used for a tall coherent
  // park crown. Never carry this weaker class onto a school campus.
  return core >= 5 && n >= 12 && hi - lo >= 18 ? 64 + core : paleCrown(data);
}
