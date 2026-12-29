import sheet from "./structure-uses.json" with { type: "json" };
import { fingerprint } from "./roof-finish.ts";

// Overlays on exact OSM rings only. Keep any inferred use separate. The pack contains indices
// within the original blocks only, never in a later GSI survey or infill.
// This overlay never modifies heights or materials of PLATEAU shapes.
export type Structure = {
  kind: number; // 1 film, 2 warehouse, 3 works, 4 tank, 5 agricultural shed, 6 garage, 7 carport, 8 parking
  tagged: boolean;
  inferredUse: boolean;
  along: boolean;
  measuredBays: number;
  tint: number;
  flat: boolean;
  pitched: boolean;
  height: number;
};
const structures = new WeakMap<number[], Structure>();
export function structure(b: number[]) {
  return structures.get(b);
}
export function attachStructures(
  key: string,
  rows: number[][],
  prefix: number,
  data: readonly number[] | undefined = sheet[key as keyof typeof sheet],
) {
  if (
    !data ||
    data.length < 4 ||
    data.length % 2 ||
    rows.length !== data[0] ||
    !Number.isInteger(prefix) ||
    prefix < 0 ||
    fingerprint(rows) !== data[1]
  )
    return 0;
  let last = prefix - 1;
  for (let j = 2; j < data.length; j += 2) {
    const index = data[j],
      code = data[j + 1];
    if (
      !Number.isInteger(index) ||
      index <= last ||
      index >= rows.length ||
      !Number.isInteger(code) ||
      code < 1 ||
      code >= 0x10000000 ||
      // Untagged: only strong optical repeats near known hothouses.
      ((code & 0x8000000) !== 0 &&
        ((code & 31) !== 1 ||
          ((code >>> 6) & 15) < 3 ||
          !((code >>> 10) & 32767) ||
          ((code >>> 25) & 3) !== 0)) ||
      ((code & 15) !== 1 && (code & 0x1ffffe0) !== 0) ||
      ((code & 0x3c0) !== 0 && !((code >>> 10) & 32767)) ||
      !(code & 15) ||
      (code & 15) > 8 ||
      ((code >> 25) & 3) === 3
    )
      return 0;
    last = index;
  }
  for (let j = 2; j < data.length; j += 2) {
    const b = rows[data[j]],
      code = data[j + 1];
    const kind = code & 15,
      tagged = !!(code & 16);
    // scripts/buildings.py defaults to 3, 7 or 10 m based only on area.
    // These lower envelopes are explicitly estimates, not additional
    // measurements. Never overwrite b[0] or a tagged source height.
    const height = tagged
      ? b[0]
      : kind === 1
        ? b[0] <= 3
          ? 3.25
          : b[0] <= 7
            ? 3.74
            : 4.16
        : kind === 5
          ? Math.min(5.25, b[0])
          : kind === 6
            ? Math.min(4.5, b[0])
            : kind === 7
              ? Math.min(3.1, b[0])
              : b[0];
    structures.set(b, {
      kind,
      tagged,
      height,
      inferredUse: !!(code & 0x8000000),
      along: !!(code & 32),
      measuredBays: (code >>> 6) & 15,
      tint: (code >>> 10) & 32767,
      flat: !!(code & 33554432),
      pitched: !!(code & 67108864),
    });
  }
  return (data.length - 2) / 2;
}

type Point2 = { x: number; y: number };
// Only used to suppress inferred urban dressing. A single hobby house or
// an isolated shed must never make a whole neighbourhood agricultural.
export function farmGroup(
  rings: readonly (readonly Point2[])[],
  x: number,
  z: number,
) {
  if (rings.length < 2) return false;
  let nearby = 0,
    adjacent = false;
  for (const ring of rings) {
    let best = Infinity;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length];
      const dx = b.x - a.x,
        dz = b.y - a.y;
      const px = x - a.x,
        pz = z - a.y;
      const t = Math.max(
        0,
        Math.min(1, (px * dx + pz * dz) / (dx * dx + dz * dz || 1)),
      );
      best = Math.min(best, (px - dx * t) ** 2 + (pz - dz * t) ** 2);
    }
    if (best < 42 ** 2) nearby++;
    if (best < 24 ** 2) adjacent = true;
    if (nearby >= 2 && adjacent) return true;
  }
  return false;
}
