// Imported only after a close-up stops over a covered cell.
import source from "./detail-gsi.json" with { type: "json" };
import { readSettlement, regionalHeight } from "./drive/settlements.ts";
import { streetStamp } from "./street-gsi-index.ts";
import type { StreetRecord } from "./street-source.ts";

const guards: Record<string, number> = source.guards;
const stamps = new WeakMap<StreetRecord[], number>();
export function matches(key: string, rows: StreetRecord[]) {
  let stamp = stamps.get(rows);
  if (stamp === undefined) {
    stamp = streetStamp(rows);
    stamps.set(rows, stamp);
  }
  return guards[key] === stamp;
}

const invalid = () => new Error("補助建物の区画と版が一致しません");
function metadata(key: string) {
  if (!Object.hasOwn(source.districts, key)) throw invalid();
  const entry = source.districts[key as keyof typeof source.districts];
  const [n, size, total, digest, mask, spans] = entry as [
    number,
    number,
    number,
    string,
    string,
    string,
  ];
  return { n, size, total, digest, mask, spans };
}
export function districtBytes(key: string) {
  return metadata(key).size;
}

export type District = Map<string, () => StreetRecord[]>;
type Run = { first: number; count: number; start: number; length: number };
export async function decodeDistrict(
  key: string,
  bytes: ArrayBuffer,
  signal?: AbortSignal,
): Promise<District> {
  const { n, size, total, digest, mask, spans } = metadata(key);
  const ranges = Uint8Array.from(atob(spans), (b) => b.charCodeAt(0));
  const bits = Uint8Array.from(atob(mask), (b) => b.charCodeAt(0));
  if (bytes.byteLength !== size || bits.length !== Math.ceil(n / 8))
    throw invalid();
  // The hash binds every selection bit and byte range to an ordinal in the exact compressed
  // tile. Never accept a valid-looking old district with the same row count.
  const joined = new Uint8Array(size + bits.length + ranges.length);
  joined.set(new Uint8Array(bytes));
  joined.set(bits, size);
  joined.set(ranges, size + bits.length);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", joined));
  if (
    Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("") !== digest
  )
    throw invalid();
  if (signal?.aborted) throw invalid();
  const raw = await new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
  ).arrayBuffer();
  if (signal?.aborted) throw invalid();
  const result: District = new Map();
  const [u, v] = key.split("-").map(Number);
  // A z12 district holds up to 16 z14 cells. Keep the decompressed file,
  // not thousands of objects for streets outside the user's view. The offline
  // index records whole record runs. Reuse the original OKB1 decoder on each.
  const file = new Uint8Array(raw);
  const table = new DataView(ranges.buffer);
  if (new DataView(raw).getUint32(8, true) !== n || ranges.length % 13)
    throw invalid();
  const groups = new Map<string, Run[]>();
  let last = 0,
    cursor = 12,
    approved = 0;
  for (let j = 0; j < ranges.length; j += 13) {
    const cell = table.getUint8(j),
      first = table.getUint16(j + 1, true),
      count = table.getUint16(j + 3, true),
      start = table.getUint32(j + 5, true),
      length = table.getUint32(j + 9, true);
    if (
      cell >= 16 ||
      first < last ||
      !count ||
      first + count > n ||
      start < cursor ||
      !length ||
      start + length > file.length
    )
      throw invalid();
    last = first + count;
    cursor = start + length;
    for (let i = first; i < last; i++)
      if (bits[i >>> 3] & (1 << (i & 7))) approved++;
    const tile = 4 * u + (cell & 3) + "-" + (4 * v + (cell >>> 2));
    if (!Object.hasOwn(guards, tile)) throw invalid();
    let runs = groups.get(tile);
    if (!runs) groups.set(tile, (runs = []));
    runs.push({ first, count, start, length });
  }
  if (approved !== total) throw invalid();
  for (const [tile, runs] of groups)
    result.set(tile, () => {
      const part: StreetRecord[] = [];
      for (const { first, count, start, length } of runs) {
        const slice = new Uint8Array(12 + length);
        slice.set(file.subarray(0, 12));
        new DataView(slice.buffer).setUint32(8, count, true);
        slice.set(file.subarray(start, start + length), 12);
        let ordinal = first;
        readSettlement(slice.buffer, key, count, (shape, _edge, code) => {
          const i = ordinal++;
          if (!(bits[i >>> 3] & (1 << (i & 7)))) return;
          if (code !== 3101 && code !== 3102) throw invalid();
          // Keep the ODV1 grid exactly. One OKB1 unit is four ODV1 ticks.
          const points = new Float32Array(shape.length - 1);
          let x0 = Infinity,
            x1 = -Infinity,
            y0 = Infinity,
            y1 = -Infinity;
          for (let j = 0; j < points.length; j += 2) {
            const x = (points[j] = (u - 3504) * 128 + shape[j + 1] / 128);
            const y = (points[j + 1] = (v - 1736) * 128 + shape[j + 2] / 128);
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y);
          }
          const a = Math.floor(x0 / 32),
            b = Math.floor(y0 / 32);
          if (a !== Math.floor(x1 / 32) || b !== Math.floor(y1 / 32))
            throw invalid();
          const owner = a + 14016 + "-" + (b + 6944);
          if (owner !== tile) throw invalid();
          // Use a separate ID range. Keep the 3102 estimate separate from
          // measurements, storeys and the unmodified school survey.
          const id = 2 ** 47 + (u * 4096 + v) * 100000 + i;
          const row: StreetRecord = {
            id,
            kind: "gsi",
            level: 0,
            measure: 0,
            points,
            x0,
            y0,
            x1,
            y1,
          };
          if (code === 3102) row.gsiEstimate = regionalHeight(shape);
          part.push(row);
        });
      }
      return part;
    });
  return result;
}

export async function loadDistrict(key: string, signal: AbortSignal) {
  const res = await fetch("./settlements/" + key + ".bin", { signal });
  if (!res.ok) throw invalid();
  const bytes = await res.arrayBuffer();
  if (signal.aborted) throw invalid();
  return decodeDistrict(key, bytes, signal);
}
