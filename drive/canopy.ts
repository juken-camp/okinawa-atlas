import { coverCell, coverKey, coverCount } from "./cover.ts";
// Meta / WRI CHM. Values are model estimates on a satellite grid, not a
// survey of trunks. Indexing is identical to WorldCover but independent.
import { CAMPUS, PARK, excludedSpace } from "./green-spaces.ts";
const levels = [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 19, 23];
export const crownStep = 69 / 8;
export const crownHeight = (code: number) => levels[code >>> 4] ?? 0;
export const crownDensity = (code: number) => (code >> 2) & 3;

export function seedAt(i: number, j: number) {
  return (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0;
}
export function crownAnchor(i: number, j: number, code: number) {
  const seed = seedAt(i + 9153, j - 5024);
  const dense = crownDensity(code) >= 2;
  // Only a coarse centre is known. Keep jitter within the detected part
  // of the cell. Never put sparse trees on a regular grid in a car park.
  const x =
    (dense ? 0.5 : 0.25 + 0.5 * (code & 1)) +
    (((seed >>> 9) % 49) - 24) * (dense ? 0.012 : 0.005);
  const z =
    (dense ? 0.5 : 0.25 + 0.5 * ((code >> 1) & 1)) +
    (((seed >>> 22) % 49) - 24) * (dense ? 0.012 : 0.005);
  return { x: (i + x) * crownStep, z: (j + z) * crownStep, seed };
}

export function acceptCrown(
  code: number,
  site: number,
  plot: number,
  land: number,
  photo: number,
) {
  const h = crownHeight(code);
  if (
    h < 3 ||
    excludedSpace(site) ||
    land === 80 ||
    land === 40 ||
    plot === 3 ||
    plot === 4 ||
    plot === 7 ||
    plot === 8 ||
    plot === 9
  )
    return false;
  // Favour positive evidence from two separate sources. A single dark
  // roof, a water pixel or a green playing surface must not create a tree.
  const park = site === PARK || plot === 6;
  const grove = plot === 1 || land === 10 || land === 95;
  const foliage = photo === 1 || photo === 2 || photo === 3;
  if (site === CAMPUS && !foliage && !grove) return false;
  if (park || grove) return true;
  if (foliage) return h >= 4 || crownDensity(code) > 0;
  if (photo === 0) return false;
  return (
    (land === 20 || land === 30 || land === 90 || plot === 2 || plot === 5) &&
    h >= 4
  );
}

// Local estimate for a large continuous stand. Retain the original fallback
// for an unobserved grove. One cell never changes the position of a street,
// plot edge, school or measured building.
export function plantHeight(code: number, seed: number) {
  return crownHeight(code) || 4.1 + ((seed >>> 13) % 50) * 0.123;
}

export async function canopyBuffer(
  folder: "canopy" | "park-canopy" | "garden-canopy",
  key: string,
  signal: AbortSignal,
) {
  const response = await fetch("./" + folder + "/" + key + ".bin", { signal });
  if (!response.ok || !response.body) throw Error("樹冠高の範囲外です");
  const buffer = await new Response(
    response.body.pipeThrough(new DecompressionStream("gzip")),
  ).arrayBuffer();
  return new Uint8Array(buffer);
}

// The horizon can see distant cells that never get vegetation geometry.
// Stream only the observer's tile and any neighbour within 280m, before
// the 164m placement radius reaches a seam. No requests in the main map.
export function canopyPages<T>(
  available: ReadonlySet<string>,
  refresh: () => void,
  loadPage: (key: string, signal: AbortSignal) => Promise<T>,
  validate: (data: T) => boolean,
) {
  type Entry = { request: AbortController; data?: T };
  const pages = new Map<number, Entry>();
  const id = (x: number, z: number) => x * 65536 + z;
  const tile = 128 * 69;
  function update(x: number, z: number, enabled = true) {
    const selected = new Set<number>();
    for (let u = Math.floor((x - 280) / tile); u <= (x + 280) / tile; u++)
      for (let v = Math.floor((z - 280) / tile); v <= (z + 280) / tile; v++) {
        const page = coverKey(u, v);
        if (!enabled || !available.has(page)) continue;
        const key = id(u, v);
        selected.add(key);
        if (pages.has(key)) continue;
        const entry: Entry = { request: new AbortController() };
        pages.set(key, entry);
        loadPage(page, entry.request.signal)
          .then((data) => {
            if (pages.get(key) !== entry || !validate(data)) return;
            entry.data = data;
            refresh();
          })
          .catch(() => {
            /* An optional layer. A revisit can retry this tile. */
          });
      }
    for (const [code, entry] of pages)
      if (!selected.has(code)) {
        entry.request.abort();
        pages.delete(code);
      }
  }
  return {
    update,
    tileAt: (u: number, v: number) => pages.get(id(u, v))?.data,
    each(visit: (data: T) => void) {
      for (const entry of pages.values()) if (entry.data) visit(entry.data);
    },
    get ready() {
      let n = 0;
      for (const p of pages.values()) if (p.data) n++;
      return n;
    },
    dispose() {
      for (const page of pages.values()) page.request.abort();
      pages.clear();
    },
  };
}

export function canopyStream(
  available: ReadonlySet<string>,
  refresh: () => void,
  loadPage = (key: string, signal: AbortSignal) =>
    canopyBuffer("canopy", key, signal),
) {
  const pages = canopyPages(
    available,
    refresh,
    loadPage,
    (data) => data.length === coverCount,
  );
  return Object.assign(pages, {
    at: (x: number, z: number) =>
      pages.tileAt(Math.floor(x / 128), Math.floor(z / 128))?.[
        coverCell(x, z)
      ] ?? 0,
  });
}
