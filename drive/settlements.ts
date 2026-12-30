import firmIndex from "./firm-buildings.json" with { type: "json" };
import { fingerprint } from "./roof-finish.ts";

// Z15 GSI vector coordinates are kept at their original precision (4096).
// A 128-unit z12 street district stores 2 of those ticks per footprint unit.
// The ordinal never shares the PLATEAU / OSM / school record namespaces.
// The encoded area band still participates in photo/store fingerprints.
// Keep the renderer's estimate separate from the raw ring and from all
// tagged OSM and PLATEAU heights. See docs/regional-heights.md.
const firmEstimates = new WeakMap<number[], number>();
const estimated = [10.6, 11.2, 13.1] as const;
export function regionalHeight(ring: number[]) {
  return firmEstimates.get(ring) ?? ring[0];
}
// The two legacy groups use independent row numbers. An OSM candidate
// has no recorded height or level count, and is paired with one 3102 ring.
// Reject the whole group on a version mismatch (including cached tiles).
// Never infer the GSI area band from an OSM default storey count.
export function attachFirmHeights(
  key: string,
  kind: 0 | 1,
  rows: number[][],
  protectedPrefix: number,
) {
  const batch = firmIndex[key as keyof typeof firmIndex]?.[kind];
  if (
    !batch ||
    batch.length < 3 ||
    !Number.isInteger(protectedPrefix) ||
    protectedPrefix < 0 ||
    protectedPrefix >= rows.length ||
    batch[0] !== rows.length ||
    fingerprint(rows) !== batch[1]
  )
    return 0;
  let previous = protectedPrefix - 1;
  for (let j = 2; j < batch.length; j++) {
    const item = batch[j];
    const i = item >>> 2;
    const band = item & 3;
    if (
      !Number.isSafeInteger(item) ||
      item < 1 ||
      item >= 4 * rows.length ||
      !band ||
      i <= previous
    )
      return 0;
    const raw = rows[i][0];
    if (
      kind === 0
        ? raw !== 3 && raw !== 7 && raw !== 10
        : Math.abs(raw - 3.3 * band) > 0.001
    )
      return 0;
    previous = i;
  }
  for (let j = 2; j < batch.length; j++) {
    const item = batch[j];
    firmEstimates.set(rows[item >>> 2], estimated[(item & 3) - 1]);
  }
  return batch.length - 2;
}

export type GsiRecord = (shape: number[], edge: number, code: number) => void;
export function readSettlement(
  raw: ArrayBuffer,
  key: string,
  count: number,
  onRecord: GsiRecord,
) {
  const view = new DataView(raw);
  const [u, v] = key.split("-").map(Number);
  if (
    raw.byteLength < 12 ||
    view.getUint32(0) !== 0x4f4b4231 ||
    view.getUint16(4, true) !== u ||
    view.getUint16(6, true) !== v ||
    view.getUint32(8, true) !== count ||
    !count ||
    count > 75000 ||
    raw.byteLength < 12 + 11 * count ||
    raw.byteLength > 12 + 450 * count
  )
    throw new Error("建物区画の情報が一致しません");
  const rows: number[][] = [];
  let cursor = 12;
  function diff() {
    let value = 0;
    for (let k = 0; k <= 14; k += 7) {
      const part = view.getUint8(cursor++);
      value |= (part & 127) << k;
      if (part < 128) return (value >>> 1) ^ -(value & 1);
    }
    throw new Error("建物の座標差分が範囲外です");
  }
  for (let i = 0; i < count; i++) {
    const n = view.getUint8(cursor++);
    const type = view.getUint8(cursor++);
    const front = view.getUint8(cursor++) - 1;
    const levels = type & 3;
    if (n < 3 || n > 75 || front >= n || type > 11 || !levels)
      throw new Error("建物の外形を確認できません");
    const ring = [levels * 3.3];
    let x = view.getUint16(cursor, true),
      z = view.getUint16(cursor + 2, true);
    cursor += 4;
    for (let j = 0; j < n; j++) {
      if (j) {
        x += diff();
        z += diff();
      }
      if (x < 1 || x > 32766 || z < 1 || z > 32766)
        throw new Error("建物の位置が区画外です");
      ring.push(x * 0.5, z * 0.5);
    }
    rows.push(ring);
    const code = 3101 + (type >> 2);
    if (code === 3102) firmEstimates.set(ring, estimated[levels - 1]);
    onRecord(ring, front, code);
  }
  if (cursor !== raw.byteLength)
    throw new Error("建物データの長さを確認できません");
  return rows;
}
