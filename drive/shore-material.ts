import { packed } from "../locality.ts";
import type { ShoreRow } from "./coast.ts";

// One run per directed OSM edge. 2 = rock, 3 = bank / pier, 4 = GSI
// gravel vicinity, 5 = OSM sand, 6 = inferred continuation of a pier,
// 7 = short sand gap inferred from both neighbours and gravel.
// Missing and 0 have no assigned finish. No elevation or width is encoded.
const runs = new WeakMap<ShoreRow, string>();
export function shoreRun(row: ShoreRow) {
  return runs.get(row);
}

export function edgeMark(rows: ShoreRow[]) {
  let h = 2166136261;
  for (const [, x, z, X, Z] of rows) {
    if (X == null || Z == null) return;
    for (const n of [x, z, X, Z]) {
      if (!Number.isFinite(n)) return;
      h = Math.imul(h ^ Math.round(n * 10), 16777619);
    }
  }
  return h >>> 0;
}

// If a page comes from a different map revision, leave its OSM water
// boundary intact and discard *all* attributes instead of shifting them.
export function applyShore(key: string, rows: ShoreRow[], data: unknown) {
  if (!Array.isArray(data) || data[0] !== 1) return false;
  const entry: unknown = data[1]?.[key];
  if (
    !Array.isArray(entry) ||
    !Number.isInteger(entry[0]) ||
    typeof entry[1] !== "string"
  )
    return false;
  const edges = rows.filter(([k]) => k === "coast");
  const values = entry[1].split(",");
  if (
    values.length !== edges.length ||
    values.some((s) => !/^[0234567]{0,40}$/.test(s)) ||
    edgeMark(edges) !== entry[0]
  )
    return false;
  let changed = false;
  for (let i = 0; i < edges.length; i++) {
    const row = edges[i],
      value = values[i];
    if ((runs.get(row) ?? "") === value) continue;
    if (value) runs.set(row, value);
    else runs.delete(row);
    changed = true;
  }
  return changed;
}

let catalog: Promise<unknown> | undefined;
export function shoreStudy() {
  return (catalog ??= packed<unknown>("shore-materials").catch(() => {
    catalog = undefined;
    return undefined;
  }));
}
