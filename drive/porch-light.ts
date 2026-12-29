import type { WindowDistrict } from "./window-wash.ts";
import {
  size,
  cells,
  below,
  step,
  pitch,
  margin,
  type RoofSamples,
} from "./sky-exposure.ts";
import type { EntryLight } from "./entry-light.ts";

// Sparse grid of diffuse irradiance, calculated alongside sky occlusion.
// World metres, like roofSamples. The aperture position, colour, output
// and occupancy of *modelled* interiors are all estimates.
export type Porch = EntryLight & { y: number };
export type LightingSamples = RoofSamples & {
  doors: Porch[];
  windows?: WindowDistrict;
};
export const spillCells = 10;
export const volumeDepth = cells + spillCells;
const stride = size * size * 4;
const edge = size + 2 * margin;
const clip = (x: number) => Math.min(1, Math.max(0, x));
const mid = (size - 1) * 0.5;

export function porchLights(
  { origin, heights, doors }: LightingSamples,
  sky: Uint8Array,
) {
  const bytes = new Uint8Array(volumeDepth * stride);
  bytes.set(sky);
  // RG: warm and cool incident power. BA: horizontal first moment of
  // incoming light. Never add the same emission uniformly on all normals.

  // Initialise neutral direction also on the other side of a dark voxel.
  for (let a = cells * stride; a < bytes.length; a += 4)
    bytes[a + 2] = bytes[a + 3] = 128;
  if (!doors.length) return bytes;
  const energy = new Float32Array(spillCells * stride);
  for (const p of doors) {
    if (!(p.power > 0 && Number.isFinite(p.x + p.z + p.y + p.nx + p.nz)))
      continue;
    const x = (p.x - origin.x) / pitch + mid,
      z = (p.z - origin.z) / pitch + mid,
      y = p.y - origin.y;
    const radius = 9 + Math.min(3, p.width) * 2;
    const reach = radius / pitch;
    const start = Math.max(0, Math.ceil(z - reach)),
      end = Math.min(size - 1, Math.floor(z + reach));
    const left = Math.max(0, Math.ceil(x - reach)),
      right = Math.min(size - 1, Math.floor(x + reach));
    const bottom = Math.max(0, Math.ceil((y + below - radius) / step)),
      top = Math.min(spillCells - 1, Math.floor((y + below + radius) / step));
    if (bottom > top) continue;
    for (let j = start; j <= end; j++)
      for (let i = left; i <= right; i++) {
        const dx = (i - x) * pitch,
          dz = (j - z) * pitch,
          r2 = dx * dx + dz * dz;
        const depth = dx * p.nx + dz * p.nz;
        if (depth <= -0.9 || r2 >= radius * radius) continue;
        const projected = clip((depth + 0.9) / Math.sqrt(2 + r2));
        // Stop light at intervening roofs. A wall's own raster cell, the
        // aperture and the receiver are excluded to avoid self occlusion.
        const n = Math.ceil(Math.sqrt(r2) / pitch);
        let clear = 1;
        for (let s = 1; s < n; s++) {
          if ((s / n) * Math.sqrt(r2) < pitch * 0.78) continue;
          const a = Math.round(x + ((i - x) * s) / n),
            b = Math.round(z + ((j - z) * s) / n);
          if (
            (a === Math.round(x) && b === Math.round(z)) ||
            (a === i && b === j)
          )
            continue;
          if (heights[(b + margin) * edge + a + margin] > y - 0.2) {
            clear = 0;
            break;
          }
        }
        if (!clear) continue;
        const beam = projected * p.power * (0.83 + 0.17 * p.width);
        const inv = 1 / Math.sqrt(r2 + 2.25);
        for (let k = bottom; k <= top; k++) {
          const dy = k * step - below - y;
          const d2 = r2 + dy * dy * (dy > 0 ? 1.92 : 1);
          if (d2 >= radius * radius) continue;
          const f = (1 - d2 / (radius * radius)) ** 2;
          const w = (f * beam) / (1 + d2 / 22);
          const a = k * stride + 4 * (j * size + i);
          energy[a] += w * p.warmth;
          energy[a + 1] += w * (1 - p.warmth);
          energy[a + 2] -= w * dx * inv;
          energy[a + 3] -= w * dz * inv;
        }
      }
  }
  for (let i = 0; i < energy.length; i += 4) {
    const sum = energy[i] + energy[i + 1];
    if (sum < 0.0001) continue;
    const base = cells * stride + i;
    bytes[base] = Math.round(255 * clip(energy[i]));
    bytes[base + 1] = Math.round(255 * clip(energy[i + 1]));
    bytes[base + 2] = Math.round(128 + (127 * energy[i + 2]) / sum);
    bytes[base + 3] = Math.round(128 + (127 * energy[i + 3]) / sum);
  }
  return bytes;
}
