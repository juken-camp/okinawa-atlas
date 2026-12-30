import index from "./shelter-survey.json" with { type: "json" };
import { fingerprint, roofFinish } from "./roof-finish.ts";
import { structure } from "./structure-use.ts";

export type Shelter = {
  source: "plateau" | "gsi" | "osm";
  sturdy: boolean;
  height: number;
  concrete: boolean;
  attachedTo?: number[];
};
const open = new WeakMap<number[], Shelter>();

// A prefix contains PLATEAU and OSM rows in the same array. Require the
// same audited index, height and entire ring before tagging an open roof.
export function attachShelters(
  key: string,
  rows: number[][],
  prefix: number,
  data: readonly number[] | undefined = index.plateau[
    key as keyof typeof index.plateau
  ],
) {
  if (!data || !data.length || data.length % 3 || rows.length < prefix)
    return 0;
  const group: Readonly<Record<number, number>> | undefined =
    index.adjacent[key as keyof typeof index.adjacent];
  let last = -1;
  for (let j = 0; j < data.length; j += 3) {
    const i = data[j],
      code = data[j + 2];
    if (
      !Number.isInteger(i) ||
      i <= last ||
      i >= prefix ||
      ![0, 1, 2, 4, 5, 6].includes(code) ||
      fingerprint([rows[i]]) !== data[j + 1]
    )
      return 0;
    last = i;
  }
  for (let j = 0; j < data.length; j += 3) {
    const ring = rows[data[j]],
      code = data[j + 2];
    const anchor = group?.[data[j]];
    open.set(ring, {
      attachedTo: anchor === undefined ? undefined : rows[anchor],
      source: "plateau",
      sturdy: !!(code & 4),
      height: ring[0],
      concrete: (code & 3) === 1,
    });
  }
  return data.length / 3;
}

export function shelter(b: number[]): Shelter | undefined {
  const tagged = open.get(b);
  if (tagged) return tagged;
  const use = structure(b);
  if (use?.kind !== 7 || use.pitched || (roofFinish(b)?.form ?? 0) > 1) return;
  return { source: "osm", sturdy: false, height: use.height, concrete: false };
}

// One packed file shared by the entire drive. Never request it for a
// district with no additional roofs. Read the local district in isolation:
// the upper x bit of its first corner encodes the 3112 classification.
const cells: Record<string, readonly number[]> = index.cells;
export function readShelters(data: ArrayBuffer, key: string) {
  const part = cells[key];
  if (!part || !Object.hasOwn(cells, key)) return [];
  const [offset, count, check] = part;
  const view = new DataView(data);
  if (
    view.byteLength !== index.bytes ||
    view.getUint32(0, false) !== 0x4f535231 ||
    8 + 16 * view.getUint32(4, true) !== view.byteLength ||
    offset < 0 ||
    count < 1 ||
    8 + (offset + count) * 16 > view.byteLength
  ) {
    throw new Error("屋根データのバージョンが異なります");
  }
  const words = Array.from({ length: count * 8 }, (_, i) =>
    view.getUint16(8 + 16 * offset + i * 2, true),
  );
  if (fingerprint([words]) !== check)
    throw new Error("屋根と区画の情報が一致しません");
  const rows: number[][] = [];
  for (let i = 0; i < words.length; i += 8) {
    const quad = words.slice(i, i + 8);
    const sturdy = !!(quad[0] & 0x8000);
    quad[0] &= 0x7fff;
    const ab = Math.hypot(quad[0] - quad[2], quad[1] - quad[3]) * (69 / 256);
    const bc = Math.hypot(quad[2] - quad[4], quad[3] - quad[5]) * (69 / 256);
    // The survey identifies the perimeter and construction class. Height
    // follows a display rule, not a laser measurement or a clearance sign.
    const metres = Math.min(
      5,
      2.65 + Math.max(0, Math.min(ab, bc) - 3.75) * 0.2 + (sturdy ? 0.51 : 0),
    );
    const row = [Math.round(metres * 10) / 10, ...quad.map((x) => x / 2)];
    open.set(row, { source: "gsi", sturdy, height: row[0], concrete: false });
    rows.push(row);
  }
  return rows;
}

let sheet: Promise<ArrayBuffer> | undefined;
async function retrieve() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  try {
    const r = await fetch("./street-shelters.bin", {
      signal: controller.signal,
    });
    if (!r.ok || !r.body) throw new Error("屋根データを取得できません");
    const reader = r.body
      .pipeThrough(new DecompressionStream("gzip"))
      .getReader();
    const bytes = new Uint8Array(index.bytes);
    let n = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (n + value.byteLength > bytes.length) {
        await reader.cancel();
        throw new Error("屋根データの上限を超えました");
      }
      bytes.set(value, n);
      n += value.byteLength;
    }
    if (n !== bytes.length) throw new Error("屋根データが不足しています");
    return bytes.buffer;
  } finally {
    clearTimeout(timeout);
  }
}

export async function extraShelters(key: string) {
  if (!Object.hasOwn(cells, key)) return [];
  const source = (sheet ??= retrieve());
  try {
    return readShelters(await source, key);
  } catch {
    // This secondary survey is optional. A failed request must not
    // keep a later visit from trying again.
    if (sheet === source) sheet = undefined;
    return [];
  }
}
