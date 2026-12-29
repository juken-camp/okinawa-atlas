// Orthographic footprint measurements in local metres. This is a diffuse
// sky visibility estimate, independent of the direct-light shadow map.
export type SkySite = { ring: readonly { x: number; y: number }[]; y: number };
export const size = 64,
  cells = 14,
  pitch = 3,
  step = 4,
  below = 16;
export const margin = 16;
const edge = size + 2 * margin,
  width = edge * pitch;
const far = -8192;
const angle = [1, edge, -1, -edge, 1];
const near = 1 / pitch,
  side = near / Math.SQRT2;
export function roofSamples(
  x: number,
  y: number,
  z: number,
  sites: readonly SkySite[],
) {
  const heights = new Float32Array(edge * edge);
  const cuts: number[] = [];
  const origin = { x: 0, y: 0, z: 0 };
  // Scan conversion uses the same world grid on every rebuild. Include
  // adjacent sites out to 48m and keep the taller part at shared footprints.
  function project(site: SkySite, dx: number, dz: number) {
    const ring = site.ring;
    if (ring.length < 3) return false;
    let lo = Infinity,
      hi = -Infinity;
    for (const p of ring) {
      lo = Math.min(lo, p.y);
      hi = Math.max(hi, p.y);
    }
    const from = Math.max(0, Math.ceil((lo - dz) / pitch)),
      to = Math.min(edge, Math.ceil((hi - dz) / pitch));
    const h = site.y - origin.y;
    let found = false;
    for (let j = from; j < to; j++) {
      const y = dz + j * pitch;
      cuts.length = 0;
      let a = ring[ring.length - 1];
      for (const b of ring) {
        if (a.y <= y !== b.y <= y)
          cuts.push(a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y));
        a = b;
      }
      if (cuts.length > 2) cuts.sort((a, b) => a - b);
      else if (cuts[0] > cuts[1]) {
        const a = cuts[0];
        cuts[0] = cuts[1];
        cuts[1] = a;
      }
      for (let k = 0; k + 1 < cuts.length; k += 2) {
        const l = Math.max(0, Math.ceil((cuts[k] - dx) / pitch)),
          r = Math.min(edge, Math.ceil((cuts[k + 1] - dx) / pitch));
        found ||= r > l;
        for (let i = l; i < r; i++)
          heights[j * edge + i] = Math.max(h, heights[j * edge + i]);
      }
    }
    return found;
  }
  origin.x = pitch * Math.round(x / pitch);
  origin.y = step * Math.round(y / step);
  origin.z = pitch * Math.round(z / pitch);
  heights.fill(far);
  const dx = origin.x - x - (width - pitch) / 2,
    dz = origin.z - z - (width - pitch) / 2;
  let max = -Infinity,
    sitesUsed = 0;
  for (const site of sites)
    if (Number.isFinite(site.y) && project(site, dx, dz)) {
      max = Math.max(max, site.y - origin.y);
      sitesUsed++;
    }
  return { heights, origin, max, sitesUsed };
}

export type RoofSamples = ReturnType<typeof roofSamples>;
export function skyExposure({ heights, max }: RoofSamples) {
  const bytes = new Uint8Array(size * size * cells * 4);
  const ray = new Float32Array(8);
  function horizon(p: number, dx: number, y: number, diagonal: boolean) {
    // Six probes of the skyline along an azimuth, then the fraction of
    // sky it covers (sine of its elevation angle). A one-storey wall at
    // the next cell matters more than an equal-height wall far away.
    const a = diagonal ? 3 : 4,
      b = diagonal ? 5 : 7,
      c = diagonal ? 8 : 11,
      d = diagonal ? 11 : 16;
    const slope =
      Math.max(
        0,
        heights[p + dx] - y,
        (heights[p + 2 * dx] - y) * 0.5,
        (heights[p + a * dx] - y) / a,
        (heights[p + b * dx] - y) / b,
        (heights[p + c * dx] - y) / c,
        (heights[p + d * dx] - y) / d,
      ) * (diagonal ? side : near);
    return slope / Math.sqrt(1 + slope * slope);
  }
  for (let k = 0; k < cells; k++) {
    const level = k * step - below;
    if (max <= level) break;
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const p = (j + margin) * edge + i + margin,
          base = 4 * ((k * size + j) * size + i);
        for (let q = 0; q < 4; q++) {
          ray[2 * q] = horizon(p, angle[q], level, false);
          ray[2 * q + 1] = horizon(p, angle[q] + angle[q + 1], level, true);
        }
        // Four directional lobes. Diagonals hide axis-aligned banding.
        for (let q = 0; q < 4; q++) {
          const v =
            ray[q * 2] * 0.42 +
            0.29 * (ray[q * 2 + 1] + ray[q === 0 ? 7 : q * 2 - 1]);
          bytes[base + q] = Math.round(255 * v);
        }
      }
  }
  return bytes;
}
