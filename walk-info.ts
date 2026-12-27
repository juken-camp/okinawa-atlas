import type { Network } from "./foot.ts";

export type RoadNote = { name: string; flags: number };
export type RoadIndex = (refs: number[]) => RoadNote[];

// The guide follows precisely the same CSR edge order as walk-*.bin.
// Check the uncompressed graph before joining. A stale guide must never be
// interpreted as an attribute of a different path.
export async function readRoadIndex(
  data: ArrayBuffer,
  net: Network,
): Promise<RoadIndex> {
  const header = new DataView(data);
  const count = net.edges.length;
  const offset = 12 + count * 3;
  if (
    data.byteLength < offset + 34 ||
    header.getUint32(0) !== 0x57435458 ||
    header.getUint32(4, true) !== net.n ||
    header.getUint32(8, true) !== count
  )
    throw Error("道路の件数が一致しません");
  const expected = new Uint8Array(data, data.byteLength - 32);
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", net.attributes.buffer as ArrayBuffer),
  );
  if (!expected.every((v, i) => v === digest[i]))
    throw Error("道路の順序が一致しません");
  const names: unknown = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(
      new Uint8Array(data, offset, data.byteLength - offset - 32),
    ),
  );
  if (
    !Array.isArray(names) ||
    names[0] !== "" ||
    !names.every((s) => typeof s === "string")
  )
    throw Error("道路名の形式が異なります");
  const types = new Uint8Array(data, 12 + count * 2, count);
  return (refs) =>
    refs.map((i) => {
      if (!Number.isInteger(i) || i < 0 || i >= count)
        throw Error("道路の参照が不正です");
      const name = names[header.getUint16(12 + 2 * i, true)],
        flags = types[i];
      if (
        name === undefined ||
        (flags & 7) === 7 ||
        (flags & 48) === 48 ||
        flags > 63
      )
        throw Error("道路の属性が不正です");
      return { name, flags };
    });
}
