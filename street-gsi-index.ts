// A fast version check over every decoded ODV1 row, including street widths,
// height tags and the exact integer coordinates. Computed once per tile.
import type { StreetRecord } from "./street-source.ts";
export function streetStamp(rows: StreetRecord[]) {
  let h = 2166136261;
  function add(value: number) {
    h = Math.imul(h ^ value, 16777619);
  }
  add(rows.length);
  for (const row of rows) {
    add(row.id);
    add(Math.floor(row.id / 4294967296));
    add(row.kind.length);
    for (let j = 0; j < row.kind.length; j++) add(row.kind.charCodeAt(j));
    add(row.level);
    add(Math.round(row.measure * 10));
    add(row.points.length);
    for (let j = 0; j < row.points.length; j++)
      add(Math.round(row.points[j] * 512));
  }
  return h >>> 0;
}
