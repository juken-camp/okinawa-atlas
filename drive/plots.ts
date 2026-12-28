// OSM land use and barriers stay in their own database, with local
// coordinates in 1/16384 of a z12 tile. Scene metres follow the route grid.
// Keep the geospatial code usable in both the browser and Node tests.
export type PlotRow = [number, number, number[], ...number[][]];
export type Plot = {
  kind: number;
  height: number;
  rings: number[][];
  left: number;
  top: number;
  right: number;
  bottom: number;
};
const metre = 69 / 128;
export const plotWidth = 384;
export const plotSize = 512;
const scale = plotSize / plotWidth;

export function decodePlots(key: string, rows: PlotRow[]) {
  const [i, j] = key.split("-").map(Number);
  const ox = (i - 3504) * 8832,
    oz = (j - 1736) * 8832;
  const result: Plot[] = [];
  for (const [kind, h, ...parts] of rows) {
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    const rings = parts.map((coords) => {
      const ring = [];
      for (let i = 0; i < coords.length; i += 2) {
        const x = ox + coords[i] * metre,
          z = oz + coords[i + 1] * metre;
        left = Math.min(left, x);
        top = Math.min(top, z);
        right = Math.max(right, x);
        bottom = Math.max(bottom, z);
        ring.push(x, z);
      }
      return ring;
    });
    result.push({ kind, height: h / 10, rings, left, top, right, bottom });
  }
  return result;
}

const area = (r: Plot) => (r.right - r.left) * (r.bottom - r.top);
export function plotsInRange(pages: Plot[][], ox: number, oz: number) {
  const land: Plot[] = [],
    walls: Plot[] = [];
  for (const page of pages)
    for (const p of page) {
      const width = p.kind < 10 ? plotWidth / 2 : 119;
      if (
        p.left > ox + width ||
        p.right < ox - width ||
        p.top > oz + width ||
        p.bottom < oz - width
      )
        continue;
      (p.kind < 10 ? land : walls).push(p);
    }
  // An enclosed pitch, paved yard etc. takes precedence over its parent.
  land.sort((a, b) => area(b) - area(a));
  return { land, walls };
}

// Scan pixel centres with the even–odd rule across *all* rings of a
// polygon. A courtyard reveals any earlier land use, not an opaque fill.
// One byte/class for vegetation queries, no canvas readback on a phone.
export function paintPlots(
  cells: Uint8Array,
  plots: Plot[],
  ox: number,
  oz: number,
) {
  cells.fill(0);
  const baseX = ox - plotWidth / 2,
    baseZ = oz - plotWidth / 2;
  const rows: number[][] = [];
  for (const p of plots) {
    let lo = plotSize,
      hi = 0;
    for (const ring of p.rings) {
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const a = (ring[j + 1] - baseZ) * scale - 0.5,
          b = (ring[i + 1] - baseZ) * scale - 0.5;
        const from = Math.max(0, Math.ceil(Math.min(a, b)));
        const until = Math.min(plotSize, Math.ceil(Math.max(a, b)));
        if (from >= until) continue;
        const start = (ring[j] - baseX) * scale - 0.5;
        const slope = ((ring[i] - ring[j]) * scale) / (b - a);
        lo = Math.min(lo, from);
        hi = Math.max(hi, until);
        for (let y = from; y < until; y++)
          (rows[y] ??= []).push(start + (y - a) * slope);
      }
    }
    for (let y = lo; y < hi; y++) {
      const row = rows[y];
      if (!row?.length) continue;
      row.sort((a, b) => a - b);
      const base = y * plotSize;
      for (let i = 0; i + 1 < row.length; i += 2) {
        const x = Math.max(0, Math.ceil(row[i])),
          end = Math.min(plotSize, Math.ceil(row[i + 1]));
        if (end > x) cells.fill(p.kind, base + x, base + end);
      }
      row.length = 0;
    }
  }
}

export function plotCell(cells: Uint8Array, x: number, z: number) {
  const i = Math.floor((x + plotWidth / 2) * scale),
    j = Math.floor((z + plotWidth / 2) * scale);
  return i < 0 || j < 0 || i >= plotSize || j >= plotSize
    ? 0
    : cells[i + j * plotSize];
}

// RGBA4444 shares WorldCover's canopy, herbaceous, crop and bare weights.
// Simultaneous full-intensity G+B denotes pavement. The shader separates
// these channels before blending with the satellite estimate.
const palette = [
  0, 0xf000, 0x0f00, 0x00f0, 0x000f, 0x4b00, 0x0f00, 0x0f00, 0x000f, 0x0ff0,
];
export function plotPixels(cells: Uint8Array, pixels: Uint16Array) {
  for (let i = 0; i < cells.length; i++) pixels[i] = palette[cells[i]];
}

// Never plant in a pitch, worksite or driveway. A satellite water pixel
// or a finer non-green image sample also takes precedence over a land tag.
export function plotHabitat(
  plot: number,
  predicted: number,
  water: boolean,
  detail: number,
) {
  if (!plot) return predicted;
  if (water || detail === 0) return 0;
  if (plot === 1) return 2;
  if (plot === 3) return 3;
  if (plot === 2 || plot === 5 || plot === 6) return 1;
  return 0;
}

// Clip a mapped segment to the detail box before tessellating it. Retain
// distances along the original segment to anchor fence posts and block UVs.
export function wallInterval(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  range: number,
) {
  let from = 0,
    to = 1;
  for (const [p, d] of [
    [ax, bx - ax],
    [az, bz - az],
  ]) {
    if (!d) {
      if (Math.abs(p) > range) return;
      continue;
    }
    const a = (-range - p) / d,
      b = (range - p) / d;
    from = Math.max(from, Math.min(a, b));
    to = Math.min(to, Math.max(a, b));
    if (to <= from) return;
  }
  if (bx === ax && bz === az) return;
  return [from, to];
}
