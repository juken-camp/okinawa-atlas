// Fine centres on the WRI / Meta 1 m canopy grid. A height peak does not
// identify the trunk or prove a planting is still there. This module never
// places a tree. Use the independent park/yard masks and exclusions first.
import { CAMPUS, PARK } from "./green-spaces.ts";
import {
  acceptCrown,
  crownHeight,
  crownDensity,
  canopyPages,
  canopyBuffer,
} from "./canopy.ts";
const page = 8192,
  step = 69 / 64;
const start = 12;
const meter = page * step;

export type Peaks = {
  east: number;
  south: number;
  words: Uint32Array;
  foliage: Uint8Array;
};
export type Peak = {
  x: number;
  z: number;
  code: number;
  photo: number;
  adjacent: number;
  garden?: boolean;
};
export function decodePeaks(
  key: string,
  bytes: Uint8Array,
  count: number,
): Peaks {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    count < 1 ||
    count > 30000 ||
    bytes.length !== start + count * 5 ||
    view.getUint32(0) !== 0x50433032 ||
    view.getUint32(8, true) !== count
  )
    throw Error("樹冠の版または長さが不正です");
  const x = view.getUint16(4, true),
    z = view.getUint16(6, true);
  if (x + "-" + z !== key) throw Error("樹冠の場所が一致しません");
  // Read as little-endian regardless of platform or byte offset.
  const words = new Uint32Array(count);
  const foliage = bytes.subarray(start + 4 * count);
  let last = -1;
  for (let i = 0; i < count; i++) {
    const bits = view.getUint32(start + 4 * i, true);
    if (bits >>> 6 <= last || ((bits >>> 2) & 15) < 2)
      throw Error("樹冠候補の順序または高さが不正です");
    const photo = foliage[i] >> 4,
      adjacent = foliage[i] & 15;
    if (
      photo < 1 ||
      photo > 4 ||
      adjacent < (photo === 4 ? 5 : 1) ||
      adjacent > 8
    )
      throw Error("写真の植生判定が不正です");
    words[i] = bits;
    last = bits >>> 6;
  }
  return {
    east: (x - 3504) * meter,
    south: (z - 1736) * meter,
    words,
    foliage,
  };
}

// Pages are sorted by row and column. Skip all distant rows even when a
// dense metropolitan tile has many thousands of candidates.
export function localPeaks(
  grid: Peaks,
  ox: number,
  oz: number,
  radius: number,
  out: Peak[],
) {
  const { east, south, words, foliage } = grid;
  const top = (oz - radius - south) / step - 0.5,
    bottom = (oz + radius - south) / step - 0.5;
  const left = (ox - radius - east) / step - 0.5,
    right = (ox + radius - east) / step - 0.5;
  if (top >= page || left >= page || bottom < 0 || right < 0) return;
  let lo = 0,
    hi = words.length;
  while (lo < hi) {
    const m = (lo + hi) >>> 1;
    if (words[m] >>> 19 < top) lo = m + 1;
    else hi = m;
  }
  for (let i = lo; i < words.length; i++) {
    const bits = words[i],
      row = bits >>> 19;
    if (row > bottom) break;
    const col = (bits >>> 6) & 8191;
    if (col < left || col > right) continue;
    const x = east + (col + 0.5) * step - ox,
      z = south + (row + 0.5) * step - oz;
    if (x * x + z * z <= radius * radius)
      out.push({
        x,
        z,
        code: (bits & 63) << 2,
        photo: foliage[i] >> 4,
        adjacent: foliage[i] & 15,
      });
  }
}

// A coherent upper crown can be displaced from the photographed foliage
// by slope, camera angle or season. Never infer a campus grove from just
// a footprint, or replace a pitch, car park or pool with vegetation.
export function eligiblePeak(
  code: number,
  site: number,
  plot: number,
  land: number,
  photo: number,
  adjacent: number,
) {
  if (site !== PARK && site !== CAMPUS) return false;
  if (!acceptCrown(code, site, plot, land, photo)) return false;
  const green = photo === 1 || photo === 2 || photo === 3;
  if (adjacent > 8) return false;
  if (site === CAMPUS) return green && adjacent >= 2;
  if (photo === 4)
    return adjacent >= 5 && crownHeight(code) >= 4 && crownDensity(code) >= 1;
  return green && adjacent >= 1;
}

// Outside mapped green sites an isolated peak is too often a roof
// edge, a traffic island or a coloured vehicle. Require contiguous
// green in the orthophoto and an independent, occupied height cell.
// No parks, campuses or forest inferred from the settlement layer.
export function eligibleGarden(
  { code, photo, adjacent }: Peak,
  site: number,
  plot: number,
  land: number,
) {
  const h = crownHeight(code);
  return site === 0 && plot !== 6 && plot !== 1 && land > 0 &&
    h >= 4 && h <= 12 && crownDensity(code) >= 1 &&
    photo >= 1 && photo <= 3 && adjacent >= 4 && adjacent <= 8 &&
    acceptCrown(code, site, plot, land, photo);
}

export function patchStream(
  counts: Record<string, number>,
  refresh: () => void,
  loadPage = (key: string, signal: AbortSignal) =>
    canopyBuffer("park-canopy", key, signal),
) {
  const pages = canopyPages(
    new Set(Object.keys(counts)),
    refresh,
    async (key, signal) =>
      decodePeaks(key, await loadPage(key, signal), counts[key]),
    (grid) => grid.words.length > 0,
  );
  return Object.assign(pages, {
    nearby(x: number, z: number, r: number) {
      const list: Peak[] = [];
      pages.each((p) => localPeaks(p, x, z, r, list));
      return list;
    },
  });
}
