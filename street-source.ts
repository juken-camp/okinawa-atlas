import files from "./detail-index.json" with { type: "json" };
import kinds from "./detail-kinds.json" with { type: "json" };
import type { LocalView } from "./street-detail.ts";

const rows = new Set(files);
export type StreetRecord = {
  id: number;
  kind: string;
  measure: number;
  // Display-only estimate for the optional 3102 layer. Never a recorded tag.
  gsiEstimate?: number;
  level: number;
  points: Float32Array;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
};
export type StreetSet = Map<string, StreetRecord[]>;
export const buildings = kinds
  .slice(0, kinds.indexOf("schoolyard"))
  .concat("gsi");
const malformed = () => new Error("街区の形式が正しくありません");

// Decode absolute positions relative to the same Mercator origin as the
// walking graph and terrain. Negative values on buildings encode levels x 10.
// Keep the OSM id to join whole geometry at cell boundaries.
export function decodeStreets(key: string, buf: ArrayBuffer): StreetRecord[] {
  const raw = new Uint8Array(buf),
    d = new DataView(buf);
  if (raw.length < 12 || d.getUint32(0) !== 0x4f445631) throw malformed();
  const i = d.getUint16(4, true),
    j = d.getUint16(6, true),
    count = d.getUint32(8, true);
  if (key !== i + "-" + j || count > 200000 || count * 6 > raw.length)
    throw malformed();
  let pos = 12;
  function value() {
    let v = 0;
    for (let mult = 1; mult <= 2 ** 49 && pos < raw.length; mult *= 128) {
      const b = raw[pos++];
      v += (b & 127) * mult;
      if (b < 128 && Number.isSafeInteger(v)) return v;
    }
    throw malformed();
  }
  function signed() {
    const n = value();
    return n % 2 ? -(n + 1) / 2 : n / 2;
  }
  const out: StreetRecord[] = [];
  for (let record = 0; record < count; record++) {
    const type = raw[pos++],
      kind = kinds[type & 63],
      level = type & 64 ? 1 : type & 128 ? -1 : 0;
    const id = value(),
      measure = signed() / 10,
      n = value();
    if (
      !kind ||
      !id ||
      (type & 192) === 192 ||
      !n ||
      n > 50000 ||
      pos + 2 * n > raw.length
    )
      throw malformed();
    const points = new Float32Array(2 * n);
    let x = (i - 1752 * 8) * 16384,
      y = (j - 868 * 8) * 16384;
    let x0 = Infinity,
      x1 = -Infinity,
      y0 = Infinity,
      y1 = -Infinity;
    for (let a = 0; a < n; a++) {
      x += signed();
      y += signed();
      if (Math.abs(x) > 1e7 || Math.abs(y) > 1e7) throw malformed();
      const p = (points[a * 2] = x / 512),
        q = (points[a * 2 + 1] = y / 512);
      x0 = Math.min(x0, p);
      x1 = Math.max(x1, p);
      y0 = Math.min(y0, q);
      y1 = Math.max(y1, q);
    }
    out.push({ id, kind, measure, level, points, x0, x1, y0, y1 });
  }
  if (pos !== raw.length) throw malformed();
  return out;
}

export function nearbyStreets(box: LocalView) {
  const keys: string[] = [];
  for (let i = Math.floor(box.left / 32); i <= Math.floor(box.right / 32); i++)
    for (
      let j = Math.floor(box.top / 32);
      j <= Math.floor(box.bottom / 32);
      j++
    ) {
      const k = i + 1752 * 8 + "-" + (j + 868 * 8);
      if (rows.has(k)) keys.push(k);
    }
  return keys;
}
export function streetRecords(
  box: LocalView,
  parts: StreetRecord[][],
): StreetSet {
  const keep = new Map<string, StreetRecord[]>();
  const seen = new Set<number>();
  for (const items of parts)
    for (const row of items) {
      if (
        row.x0 > box.right + 0.35 ||
        row.x1 < box.left - 0.35 ||
        row.y0 > box.bottom + 0.35 ||
        row.y1 < box.top - 0.35
      )
        continue;
      // Nodes occur in a single tile. A node and a way can have the same id.
      if (row.points.length > 2) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
      }
      if (!keep.has(row.kind)) keep.set(row.kind, []);
      keep.get(row.kind)!.push(row);
    }
  return keep;
}

export function streetCache(redraw: () => void) {
  const cache = new Map<string, StreetRecord[]>(),
    loading = new Set<string>(),
    failed = new Map<string, number>();
  let wait = 0,
    desired = "";
  async function load(k: string) {
    loading.add(k);
    try {
      const res = await fetch("./streets/" + k + ".bin");
      if (!res.ok || !res.body) throw malformed();
      const bytes = await new Response(
        res.body.pipeThrough(new DecompressionStream("gzip")),
      ).arrayBuffer();
      const rows = decodeStreets(k, bytes);
      cache.set(k, rows);
      failed.delete(k);
      if (cache.size > 12) {
        const protectedKeys = desired.split(",");
        for (const old of cache.keys())
          if (!protectedKeys.includes(old)) {
            cache.delete(old);
            break;
          }
      }
    } catch {
      failed.set(k, performance.now());
    } finally {
      loading.delete(k);
      if (desired.split(",").includes(k)) redraw();
    }
  }
  return function lookup(box: LocalView | undefined) {
    const wanted = box ? nearbyStreets(box) : [];
    if (wanted.length > 6) wanted.length = 0;
    const key = wanted.join(",");
    if (key !== desired) {
      clearTimeout(wait);
      wait = 0;
      desired = key;
    }
    if (!key) return { state: "idle" } as const;
    const missing = wanted.filter((k) => !cache.has(k));
    if (
      missing.some(
        (k) => performance.now() - (failed.get(k) ?? -Infinity) < 30000,
      )
    )
      return { state: "fallback" } as const;
    if (!missing.length)
      return {
        state: "ready",
        parts: wanted.map((k) => cache.get(k)!),
      } as const;
    if (!wait && missing.some((k) => !loading.has(k))) {
      wait = window.setTimeout(() => {
        wait = 0;
        for (const k of missing)
          if (!cache.has(k) && !loading.has(k)) void load(k);
      }, 80);
    }
    return { state: "loading" } as const;
  };
}
