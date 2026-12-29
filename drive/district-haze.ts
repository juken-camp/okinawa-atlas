// Low-frequency return from lit windows and ground floors. Estimate the
// light scattered by humid air separately from direct light on surfaces.
// Aligned world samples give a continuous answer across district changes.
import type { Porch } from "./porch-light.ts";

const radius = 56,
  step = 12,
  side = 13,
  mid = (side - 1) / 2;
export type Haze = { x: number; z: number; levels: Float32Array };
export function districtHaze(
  x: number,
  z: number,
  lamps: readonly Porch[],
): Haze {
  const levels = new Float32Array(side * side);
  const left = step * (Math.round(x / step) - mid),
    back = step * (Math.round(z / step) - mid);
  for (const lamp of lamps) {
    if (!(lamp.power > 0 && Number.isFinite(lamp.power + lamp.x + lamp.z)))
      continue;
    const u = lamp.x - left,
      v = lamp.z - back;
    const i0 = Math.max(0, Math.ceil((u - radius) / step)),
      i1 = Math.min(side - 1, Math.floor((u + radius) / step));
    const j0 = Math.max(0, Math.ceil((v - radius) / step)),
      j1 = Math.min(side - 1, Math.floor((v + radius) / step));
    const flux = lamp.power * Math.min(2, lamp.width + 0.41);
    for (let j = j0; j <= j1; j++) {
      const dy = step * j - v;
      for (let i = i0; i <= i1; i++) {
        const dx = step * i - u;
        const f = 1 - (dx * dx + dy * dy) / (radius * radius);
        if (f > 0) levels[j * side + i] += flux * f * f;
      }
    }
  }
  return { x: left, z: back, levels };
}

export function hazeAt(data: Haze | undefined, x: number, z: number) {
  if (!data) return 0;
  const u = (x - data.x) / step,
    v = (z - data.z) / step;
  if (!(u > 0 && v > 0 && u < side - 1 && v < side - 1)) return 0;
  const i = Math.floor(u),
    j = Math.floor(v),
    cell = j * side + i;
  const a = u - i,
    b = v - j,
    L = data.levels;
  const flux =
    (L[cell] * (1 - a) + L[cell + 1] * a) * (1 - b) +
    (L[cell + side] * (1 - a) + L[cell + side + 1] * a) * b;
  // Fall off at the old field boundary if a new tile has not arrived yet.
  return (
    (Math.min(1, 0.5 * Math.min(u, v, side - 1 - u, side - 1 - v)) * flux) /
    (flux + 4.6)
  );
}
