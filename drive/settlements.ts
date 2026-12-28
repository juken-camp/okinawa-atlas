// Z15 GSI vector coordinates are kept at their original precision (4096).
// A 128-unit z12 street district stores 2 of those ticks per footprint unit.
// The ordinal never shares the PLATEAU / OSM / school record namespaces.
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
    onRecord(ring, front, 3101 + (type >> 2));
  }
  if (cursor !== raw.byteLength)
    throw new Error("建物データの長さを確認できません");
  return rows;
}
