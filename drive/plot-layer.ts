import { patchStream } from "./park-peaks.ts";
import counts from "./park-crowns.json";
import settlement from "./garden-crowns.json";
import { canopyBuffer, canopyStream } from "./canopy.ts";
import { readSpaces, spaceCoverage, type GreenSite } from "./green-spaces.ts";
import {
  coastField,
  exposedAt,
  seaAt,
  type CoastCache,
  type ShoreRow,
} from "./coast";
import * as T from "three";
import index from "../map-index.json";
import { packed } from "../locality.ts";
import { preparing } from "./drive-assets";
import {
  decodePlots,
  paintPlots,
  plotCell,
  plotPixels,
  plotsInRange,
  plotSize,
  plotWidth,
  type Plot,
  type PlotRow,
} from "./plots";

const seen = new Set(index);
let openSpaces: Promise<GreenSite[]> | undefined;
function greenSites() {
  return (openSpaces ??= packed<number[][]>("street/green-spaces")
    .then(readSpaces)
    .catch(() => {
      openSpaces = undefined;
      return [];
    }));
}
const cache = new Map<string, Promise<Plot[] | undefined>>();
function page(id: string) {
  const hit = cache.get(id);
  if (hit) return hit;
  const result = packed<PlotRow[]>("plots/" + id)
    .then((data) => decodePlots(id, data))
    .catch(() => {
      if (cache.get(id) === result) cache.delete(id);
      return undefined;
    });
  cache.set(id, result);
  if (cache.size > 6) cache.delete(cache.keys().next().value!);
  return result;
}

// The app has one active drive camera. This texture follows the nearby land,
// never the whole 8.8 km tile. Align all pages to one grid across tile edges.
const mask = { value: null as T.DataTexture | null };
const origin = { value: new T.Vector2() };
const shore = { value: null as T.DataTexture | null };
export const plotUniforms = { localPlots: mask, plotOrigin: origin, shore };
export const plotUV = `((modelMatrix*vec4(position,1.)).xz-plotOrigin)*(69./${plotWidth}.)+.5`;

export function nearPlots(refresh: () => void) {
  let request = "",
    dirty = true,
    alive = true;
  let pages: Plot[][] = [];
  let plotsReady = false;
  let sites: GreenSite[] = [];
  const spaces = spaceCoverage();
  const crowns = canopyStream(seen, refresh);
  const peaks = patchStream(counts, refresh);
  const yards = patchStream(settlement, refresh, (key, signal) =>
    canopyBuffer("garden-canopy", key, signal),
  );
  preparing(greenSites()).then((data) => {
    if (!alive || !data.length) return;
    sites = data;
    dirty = true;
    refresh();
  });
  let x0 = NaN,
    z0 = NaN,
    surfaces = 0,
    gardens = false,
    walls: Plot[] = [];
  const cells = new Uint8Array(plotSize * plotSize);
  const pixels = new Uint16Array(cells.length);
  const tex = new T.DataTexture(
    pixels,
    plotSize,
    plotSize,
    T.RGBAFormat,
    T.UnsignedShort4444Type,
  );
  tex.magFilter = T.LinearFilter;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  mask.value = tex;
  const coastSize = 384;
  let previous: ShoreRow[] | undefined,
    edges = 0;
  const sea = new Uint8Array(4 * coastSize * coastSize);
  const coastCache: CoastCache = {};
  const finish = { sand: 0, hard: 0, rock: 0 };
  const edge = new T.DataTexture(sea, coastSize, coastSize, T.RGBAFormat);
  edge.minFilter = edge.magFilter = T.LinearFilter;
  edge.needsUpdate = true;
  shore.value = edge;
  function update(ox: number, oz: number, rows: ShoreRow[]) {
    crowns.update(ox, oz);
    const ids: string[] = [];
    for (
      let i = Math.floor((ox - 420) / 8832);
      i <= Math.floor((ox + 420) / 8832);
      i++
    )
      for (
        let j = Math.floor((oz - 420) / 8832);
        j <= Math.floor((oz + 420) / 8832);
        j++
      ) {
        const id = 3504 + i + "-" + (1736 + j);
        if (seen.has(id)) ids.push(id);
      }
    const name = ids.join(",");
    if (name !== request) {
      request = name;
      plotsReady = false;
      // A slow response for the previous island must not replace a newer one.
      preparing(Promise.all(ids.map(page))).then((data) => {
        if (alive && name === request) {
          // An empty plot page is valid. Missing data is different,
          // in particular near the boundary between two districts.
          plotsReady = ids.length > 0 && data.every(p => p !== undefined);
          pages = data.filter((p): p is Plot[] => !!p);
          dirty = true;
          refresh();
        }
      });
    }
    const x = Math.round(ox / 3) * 3,
      z = Math.round(oz / 3) * 3;
    if (previous !== rows || x !== x0 || z !== z0) {
      previous = rows;
      const next = coastField(
        sea,
        coastSize,
        plotWidth,
        rows,
        x,
        z,
        coastCache,
      );
      finish.sand = finish.hard = finish.rock = 0;
      if (next) {
        // Count final land cells in the uploaded material mask. A coast
        // file being present does not guarantee a visible finish.
        for (let n = 0; n < sea.length; n += 4) {
          if (sea[n] || sea[n + 1] < 158) continue;
          if (sea[n + 2]) {
            if (sea[n + 3]) finish.rock++;
            else finish.sand++;
          } else if (sea[n + 3]) finish.hard++;
        }
      }
      if (edges || next) edge.needsUpdate = true;
      edges = next;
    }
    if (dirty || x !== x0 || z !== z0) {
      x0 = x;
      z0 = z;
      dirty = false;
      const local = plotsInRange(pages, x, z);
      walls = local.walls;
      surfaces = local.land.length;
      gardens = local.land.some((p) => p.kind === 6);
      paintPlots(cells, local.land, x, z);
      plotPixels(cells, pixels);
      spaces.paint(sites, x, z, cells, pixels);
      origin.value.set(x / 69, z / 69);
      tex.needsUpdate = true;
    }
    // Only request the fine CHM data where mapped parks or campuses are
    // in range. Keep the 8.6 m layer active if masks or peaks are missing.
    peaks.update(ox, oz, spaces.greens > 0);
    const range = innerWidth < 800 ? 124 : 164;
    const nearby = peaks.nearby(ox, oz, range);
    // An unloaded exclusion mask is not proof of an empty site.
    const masksReady = plotsReady && sites.length > 0;
    yards.update(ox, oz, masksReady);
    if (masksReady) {
      for (const p of yards.nearby(ox, oz, range)) {
        p.garden = true;
        nearby.push(p);
      }
    }
    return {
      walls,
      yardPages: yards.ready,
      masksReady,
      peakPages: peaks.ready,
      peaks: nearby,
      surfaces,
      greens: spaces.greens,
      parkArea: gardens || !!spaces.greens,
      canopyAt: crowns.at,
      canopyPages: crowns.ready,
      site: (x: number, z: number) => spaces.use(x + (ox - x0), z + (oz - z0)),
      edges,
      finish,
      exposed: (x: number, z: number) =>
        edges > 0 &&
        exposedAt(sea, coastSize, plotWidth, x + (ox - x0), z + (oz - z0)),
      water: (x: number, z: number) =>
        edges > 0 &&
        seaAt(sea, coastSize, plotWidth, x + (ox - x0), z + (oz - z0)),
      at: (x: number, z: number) =>
        plotCell(cells, x + (ox - x0), z + (oz - z0)),
    };
  }
  return {
    update,
    dispose() {
      alive = false;
      crowns.dispose();
      peaks.dispose();
      yards.dispose();
      if (mask.value === tex) mask.value = null;
      if (shore.value === edge) shore.value = null;
      edge.dispose();
      tex.dispose();
    },
  };
}
