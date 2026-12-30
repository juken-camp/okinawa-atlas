import { below, cells, pitch, size, step } from "./sky-exposure.ts";
type Vec = { x: number; y: number; z: number };
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => {
  x = clamp(x);
  return x * x * (3 - 2 * x);
};

// Sample a nine-point cone around the observer in the same grid used
// for skylight. Values are directional, so looking toward a nearby
// shaded wall can change the meter even at a fixed location.
export function streetMeter(
  data: ArrayLike<number>,
  centre: Vec,
  camera: Vec,
  forward: Vec,
  sun: Vec,
) {
  const x = (camera.x - centre.x) / pitch + (size - 1) / 2;
  const z = (camera.z - centre.z) / pitch + (size - 1) / 2;
  const y = (camera.y - centre.y + below) / step;
  const edge = Math.min(
    x,
    z,
    size - 1 - x,
    size - 1 - z,
    y * 3,
    (cells - 1 - y) * 3,
  );
  const length = Math.hypot(forward.x, forward.z);
  if (!(edge > 4 && length > 0.55 && data.length >= size * size * cells * 4))
    return 0;
  const dx = forward.x / length,
    dz = forward.z / length;
  const toView = 1 / (Math.abs(dx) + Math.abs(dz));
  const toSun = 1 / Math.max(1e-4, Math.abs(sun.x) + Math.abs(sun.z));
  const k = Math.floor(y),
    ty = y - k;
  let field = 0,
    occluded = 0,
    surround = 0;
  for (let level = 0; level < 3; level++) {
    const l = level * 0.87;
    for (let n = -1; n <= 1; n++) {
      const transverse = n * (0.3 + l * 0.48);
      const u = x + dx * l - dz * transverse,
        v = z + dz * l + dx * transverse;
      const i = Math.floor(u),
        j = Math.floor(v);
      const a = u - i,
        b = v - j;
      const weight =
        (n === 0 ? 0.5 : 0.25) *
        (level === 0 ? 0.5 : level === 1 ? 0.33 : 0.17);
      for (let t = 0; t < 8; t++) {
        const r = t & 1,
          s = (t >> 1) & 1,
          depth = t >> 2;
        const c = 4 * (i + r + size * (j + s + size * (k + depth)));
        const w =
          ((r ? a : 1 - a) * (s ? b : 1 - b) * (depth ? ty : 1 - ty) * weight) /
          255;
        const E = data[c],
          S = data[c + 1],
          W = data[c + 2],
          N = data[c + 3];
        const EW = dx > 0 ? E : W,
          NS = dz > 0 ? S : N;
        field += w * (EW * Math.abs(dx) + NS * Math.abs(dz)) * toView;
        surround += w * (E + S + W + N) * 0.25;
        occluded +=
          w *
          ((sun.x > 0 ? E : W) * Math.abs(sun.x) +
            (sun.z > 0 ? S : N) * Math.abs(sun.z)) *
          toSun;
      }
    }
  }
  const facing = sun.x * dx + sun.z * dz;
  const shield = smooth((occluded - 0.25) / 0.56);
  const primary = smooth((field - 0.18) / 0.53);
  const street = smooth((surround - 0.2) / 0.43);
  const shade =
    0.47 * primary * smooth((facing + 0.42) / 0.58) +
    0.28 * shield +
    0.25 * street;
  return shade * smooth((edge - 4) / 5) * smooth((length - 0.55) / 0.42);
}

// The baseline is calibrated for an open street in daylight.
// Allow less than one additional stop on the sheltered side of a block.
// Keep darkness, covered routes, rain and distant views independently lit.
export function lensGain(
  blocked: number,
  sunHeight: number,
  tunnel: number,
  lift: number,
  wet: number,
  night: number,
) {
  return (
    clamp(blocked) *
    0.91 *
    smooth((sunHeight - 0.11) / 0.45) *
    (1 - clamp(tunnel)) *
    (1 - clamp(lift)) *
    (1 - clamp(wet)) *
    (1 - clamp(night))
  );
}

export function daylightMeter() {
  let last = -Infinity;
  let ev = 0;
  return (target: number, now: number, travelling: boolean) => {
    const dt = now - last;
    last = now;
    // During navigation the meter follows a change in illumination in
    // logarithmic space. No timer or extra redraw when paused or seeking.
    if (!travelling || dt > 1550 || dt < 0 || !Number.isFinite(dt)) ev = target;
    else
      ev +=
        (target - ev) *
        -Math.expm1(-Math.min(200, dt) / (target > ev ? 620 : 350));
    return 1.08 * Math.pow(2, ev);
  };
}
