// Optional local map overlay. Missing inventory, a stale source tile or a
// network failure leaves the existing ODV1 map available independently.
import grid from "./detail-gsi-grid.json" with { type: "json" };
import {
  nearbyStreets,
  streetRecords,
  type StreetRecord,
  type StreetSet,
} from "./street-source.ts";
import type { LocalView } from "./street-detail.ts";
import type { District } from "./street-gsi-data.ts";

type Data = typeof import("./street-gsi-data.ts");
type Tile = { key: string; district: string; part: StreetRecord[] };
type Overlay = { key: string; parts: StreetRecord[][] };
const coverage: Record<string, number> = grid;

// One bit per z16 subtile, row major. Tests the whole box, not just its centre.
export function touchedCells(
  left: number,
  top: number,
  right: number,
  bottom: number,
) {
  let mask = 0;
  for (
    let y = Math.max(0, Math.floor(top / 8));
    y <= Math.min(3, Math.floor(bottom / 8));
    y++
  ) {
    for (
      let x = Math.max(0, Math.floor(left / 8));
      x <= Math.min(3, Math.floor(right / 8));
      x++
    )
      mask |= 1 << (4 * y + x);
  }
  return mask;
}

function targets(box?: LocalView, parts?: StreetRecord[][]) {
  const result: Tile[] = [];
  if (
    !box ||
    !parts ||
    Math.max(box.right - box.left, box.bottom - box.top) > 23
  )
    return result;
  const keys = nearbyStreets(box);
  if (!keys.length || keys.length !== parts.length) return result;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (!coverage[key]) continue;
    const [x, y] = key.split("-").map(Number);
    const dx = (x - 14016) * 32,
      dy = (y - 6944) * 32;
    if (
      !(
        coverage[key] &
        touchedCells(
          box.left - dx,
          box.top - dy,
          box.right - dx,
          box.bottom - dy,
        )
      )
    )
      continue;
    result.push({ key, district: (x >> 2) + "-" + (y >> 2), part: parts[i] });
  }
  // A viewport can straddle several districts. Prioritise its centre when the
  // compressed byte budget cannot include every neighbour in one request set.
  const center =
    3504 +
    Math.floor((box.left + box.right) / 256) +
    "-" +
    (1736 + Math.floor((box.top + box.bottom) / 256));
  return result.sort(
    (a, b) => Number(b.district === center) - Number(a.district === center),
  );
}
function approved(api: Data, tiles: Tile[]) {
  let remaining = 280000;
  const chosen = new Set<string>();
  return tiles.filter(({ district, key, part }) => {
    if (!api.matches(key, part)) return false;
    if (chosen.has(district)) return true;
    const size = api.districtBytes(district);
    if (size > remaining) return false;
    remaining -= size;
    chosen.add(district);
    return true;
  });
}

export function streetGsi(
  redraw: () => void,
  prepare: () => Promise<Data> = () => import("./street-gsi-data.ts"),
) {
  const cache = new Map<string, District>();
  const failed = new Map<string, number>();
  const recent = new Map<() => StreetRecord[], StreetRecord[]>();
  let desired: Tile[] = [],
    current: Overlay | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active: AbortController | undefined;
  let api: Data | undefined;
  let retryAt = Infinity;

  function cached(tiles: Tile[]) {
    const parts: StreetRecord[][] = [],
      keys: string[] = [];
    for (const { key, district } of tiles) {
      const group = cache.get(district);
      const decode = group?.get(key);
      if (!group || !decode) continue;
      const rows = recent.get(decode) ?? decode();
      if (!rows.length) continue;
      recent.delete(decode);
      recent.set(decode, rows);
      if (recent.size > 5) recent.delete(recent.keys().next().value!);
      // Keep the visible districts at the back of the LRU.
      cache.delete(district);
      cache.set(district, group);
      parts.push(rows);
      keys.push(key);
    }
    return parts.length ? { parts, key: keys.join(",") } : undefined;
  }
  async function load(ticket: AbortController) {
    timer = undefined;
    const { signal } = ticket;
    try {
      api ??= await prepare();
      if (signal.aborted) return;
      const wanted = approved(api, desired);
      const pending = new Set(wanted.map((t) => t.district));
      // Serial, at most four adjacent districts. A change of view cancels the
      // remaining queue. Publish once instead of rebuilding the mesh per tile.
      for (const key of pending) {
        if (cache.has(key) || signal.aborted) continue;
        const cooldown = failed.get(key) ?? 0;
        if (cooldown > performance.now()) {
          retryAt = Math.min(retryAt, cooldown);
          continue;
        }
        const stop = new AbortController();
        const cancel = () => stop.abort();
        signal.addEventListener("abort", cancel, { once: true });
        const timeout = setTimeout(cancel, 8000);
        try {
          const next = await api.loadDistrict(key, stop.signal);
          if (signal.aborted) return;
          cache.set(key, next);
          failed.delete(key);
          while (cache.size > 4) {
            const old = [...cache.keys()].find((k) => !pending.has(k));
            if (!old) break;
            for (const entry of cache.get(old)!.values()) recent.delete(entry);
            cache.delete(old);
          }
        } catch {
          if (!signal.aborted) {
            const until = performance.now() + 30000;
            failed.set(key, until);
            retryAt = Math.min(retryAt, until);
          }
        } finally {
          clearTimeout(timeout);
          signal.removeEventListener("abort", cancel);
        }
      }
      if (!signal.aborted) current = cached(wanted);
    } catch {
      if (!signal.aborted) retryAt = performance.now() + 30000;
    } finally {
      if (active === ticket) {
        active = undefined;
        redraw();
      }
    }
  }
  return function lookup(box?: LocalView, parts?: StreetRecord[][]) {
    const next = targets(box, parts);
    if (
      next.length === desired.length &&
      next.every(
        (t, i) => t.key === desired[i].key && t.part === desired[i].part,
      ) &&
      (active || performance.now() < retryAt)
    )
      return current;
    clearTimeout(timer);
    active?.abort();
    active = undefined;
    desired = next;
    retryAt = Infinity;
    current = undefined;
    if (!desired.length) return;
    if (api) {
      try {
        const wanted = approved(api, desired);
        current = cached(wanted);
        if (wanted.every((t) => cache.has(t.district))) return current;
      } catch {
        return;
      }
    }
    const ticket = (active = new AbortController());
    timer = setTimeout(() => void load(ticket), 140);
    return current;
  };
}

const rowLimit = 850;
const vertexLimit = 5600;
type Projection = { matrix: readonly number[]; ground: number };

// Only the overflow path computes screen priorities. Use the same camera as
// the terrain. A footprint near the edge can still touch the image even if
// its centre is outside it. Bound both its sides and its roof in clip space.
function trim(rows: StreetRecord[], { matrix: m, ground }: Projection) {
  // 0.2 map units covers the tallest optional estimate (13.1 m) on level
  // ground. This bound affects ranking only, never coordinates or heights.
  const y = ground + 0.1;
  const a = m.map(Math.abs);
  function distance(row: StreetRecord) {
    const x = (row.x0 + row.x1) / 2,
      z = (row.y0 + row.y1) / 2,
      dx = (row.x1 - row.x0) / 2,
      dz = (row.y1 - row.y0) / 2;
    const w =
      m[3] * x + m[7] * y + m[11] * z + m[15] +
      a[3] * dx + a[7] * 0.1 + a[11] * dz;
    if (w <= 0) return Infinity;
    const u =
      Math.abs(m[0] * x + m[4] * y + m[8] * z + m[12]) -
      a[0] * dx - a[4] * 0.1 - a[8] * dz;
    const v =
      Math.abs(m[1] * x + m[5] * y + m[9] * z + m[13]) -
      a[1] * dx - a[5] * 0.1 - a[9] * dz;
    return Math.max(0, u, v) / w;
  }
  // Values <= 1 can touch the screen. Prefer those to the extra margin
  // retained for short pans. Break ties by stable source ID, not load order.
  const ranked = rows.map((row) => ({ row, score: distance(row) }));
  ranked.sort((a, b) => a.score - b.score || a.row.id - b.row.id);
  let n = 0,
    vertices = 0;
  for (const { row } of ranked) {
    vertices += row.points.length / 2;
    if (n === rowLimit || vertices > vertexLimit) break;
    rows[n++] = row;
  }
  rows.length = n;
}

// Attach to the freshly filtered display set only. Keep all original rows and
// use the same clipping, elevation and raster/mesh path as the school surveys.
export function appendGsi(
  box: LocalView,
  base: StreetSet,
  overlay: Overlay | undefined,
  projection: () => Projection,
) {
  if (!overlay) return 0;
  const rows = streetRecords(box, overlay.parts).get("gsi");
  if (!rows?.length) return 0;
  let vertices = 0;
  for (const b of rows) {
    vertices += b.points.length / 2;
    if (rows.length > rowLimit || vertices > vertexLimit) {
      trim(rows, projection());
      break;
    }
  }
  base.set("gsi", (base.get("gsi") ?? []).concat(rows));
  return rows.length;
}
