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
// Diffuse solid angle over the skyline, using the same 3m projected
// roof samples as the window/porch volume. Precompute which cells an
// azimuth actually crosses rather than skipping over the nearest facades.
function coneGrid(n: number) {
  const data = [];
  let area = 0;
  for (let q = 0; q < n; q++) {
    // Half sectors never run on a cell boundary. Use a multiple of 8 so
    // rotating a neighbourhood by 90 degrees preserves its occlusion.
    const theta = (q + 0.5) * ((2 * Math.PI) / n);
    const u = Math.cos(theta),
      v = Math.sin(theta);
    const dx = Math.sign(u),
      dz = Math.sign(v) * edge;
    let p = 0;
    const wx = 1 / Math.abs(u),
      wz = 1 / Math.abs(v);
    let a = 0.5 * wx,
      b = 0.5 * wz;
    const index = [],
      scale = [];
    for (;;) {
      const d = Math.min(a, b);
      if (d > margin) break;
      if (a < b) {
        p += dx;
        a += wx;
      } else {
        p += dz;
        b += wz;
      }
      index.push(p);
      scale.push(1 / (d * pitch));
    }
    data.push({
      index: Int16Array.from(index),
      scale: Float32Array.from(scale),
      x: u > 0 ? 0 : 2,
      z: v > 0 ? 1 : 3,
      u: Math.abs(u),
      v: Math.abs(v),
    });
    if (u > 0) area += u;
  }
  for (const r of data) {
    r.u *= 255 / area;
    r.v *= 255 / area;
  }
  return data;
}
// Normalised cosine lobes east, south, west, north. On each ray
// the horizon covers sin(elevation) of the visible sky. Only the
// indirect component uses this estimate. Direct shadows stay separate.
const cones = coneGrid(24);

// Keep a single previous sky in the worker. Building and lamp lists
// are never retained. The height grid is snapped to 3 m so a point that
// is still visible after a step sees precisely the same sampled rays.
// Check every input within 48 m in both axes with a summed-area table.
// This also catches an edited roof outside the emitted 64x64 core.
type Prior = {
  origin: RoofSamples["origin"];
  heights: Float32Array;
  sky: Uint8Array;
};
const prefix = edge + 1;
function overlap(
  { origin, heights }: RoofSamples,
  prior: Prior,
  diff: Uint16Array,
) {
  const before = prior.origin;
  const dx = (origin.x - before.x) / pitch,
    dz = (origin.z - before.z) / pitch;
  if (
    origin.y !== before.y ||
    !Number.isInteger(dx) ||
    !Number.isInteger(dz) ||
    Math.abs(dx) >= size ||
    Math.abs(dz) >= size
  )
    return;
  for (let j = 0; j < edge; j++) {
    let row = 0;
    const z = j + dz;
    for (let i = 0; i < edge; i++) {
      const x = i + dx;
      if (
        z < 0 ||
        z >= edge ||
        x < 0 ||
        x >= edge ||
        heights[j * edge + i] !== prior.heights[z * edge + x]
      )
        row++;
      const a = j * prefix + i + 1;
      diff[a + prefix] = diff[a] + row;
    }
  }
  const w = margin * 2 + 1;
  return {
    base: 4 * (dz * size + dx),
    same(i: number, j: number) {
      const a = j * prefix + i,
        b = a + w * prefix;
      return diff[b + w] - diff[b] === diff[a + w] - diff[a];
    },
  };
}
export function rollingSky() {
  let prior: Prior | undefined;
  const diff = new Uint16Array(prefix * prefix);
  return function (data: RoofSamples) {
    const shift = prior && overlap(data, prior, diff);
    const bytes = renderSky(data, shift && prior?.sky, shift);
    // The sender may transfer bytes out and detach its buffer.
    prior = { heights: data.heights, origin: data.origin, sky: bytes.slice() };
    return bytes;
  };
}

export function skyExposure(data: RoofSamples) {
  return renderSky(data);
}
function renderSky(
  { heights, max }: RoofSamples,
  prior?: Uint8Array,
  shift?: ReturnType<typeof overlap>,
) {
  const bytes = new Uint8Array(size * size * cells * 4);
  const count = Math.max(0, Math.min(cells, Math.ceil((max + below) / step)));
  if (!count) return bytes;
  const stride = size * size * 4;
  const rays = new Float64Array(cells);
  const cover = new Float64Array(4 * cells);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const p = (j + margin) * edge + i + margin;
      if (prior && shift && shift.same(i, j)) {
        let at = 4 * (j * size + i);
        const end = count * stride + at;
        for (; at < end; at += stride) {
          const src = at + shift.base;
          bytes[at] = prior[src];
          bytes[at + 1] = prior[src + 1];
          bytes[at + 2] = prior[src + 2];
          bytes[at + 3] = prior[src + 3];
        }
        continue;
      }
      cover.fill(0);
      for (let k = 0; k < cones.length; k++) {
        const r = cones[k];
        const off = r.index,
          mul = r.scale;
        let top = -below,
          end = 0;
        for (let m = 0; m < off.length; m++) {
          const h = heights[p + off[m]];
          // With increasing distance only a higher roof can cross the
          // existing skyline at any height. Merge all levels in one pass.
          if (h <= top) continue;
          top = h;
          const next = Math.min(count, Math.ceil((h + below) / step));
          const inv = mul[m];
          for (let l = next - 1; l >= 0; l--) {
            const angle = (h + below - l * step) * inv;
            // If a nearer roof wins here it also wins at every lower level.
            // The nearer line gains slope faster as the observer descends.
            if (l < end && angle <= rays[l]) break;
            rays[l] = angle;
          }
          end = next;
          if (top >= max) break;
        }
        for (let l = 0; l < end; l++) {
          const slope = rays[l];
          const amount = slope / Math.sqrt(1 + slope * slope);
          cover[l * 4 + r.x] += r.u * amount;
          cover[l * 4 + r.z] += r.v * amount;
        }
      }
      let base = (j * size + i) * 4;
      for (let l = 0; l < count; l++) {
        const c = l * 4;
        bytes[base] = Math.round(cover[c]);
        bytes[base + 1] = Math.round(cover[c + 1]);
        bytes[base + 2] = Math.round(cover[c + 2]);
        bytes[base + 3] = Math.round(cover[c + 3]);
        base += stride;
      }
    }
  return bytes;
}
