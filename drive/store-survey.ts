import survey from "./store-survey.json" with { type: "json" };
import { fingerprint } from "./roof-finish.ts";

// Ordinals must agree with scripts/store-survey.py. These are types of
// facilities, not brands, verified tenants, opening times or shop photos.
export const storeKinds = [
  "meal",
  "shops",
  "local",
  "market",
  "pharmacy",
  "cafe",
  "bread",
  "barber",
  "linen",
  "dive",
  "gift",
  "fruit",
  "treat",
  "flower",
  "book",
  "bank",
  "post",
  "pub",
  "bar",
  "food",
  "soba",
  "noodle",
  "dry",
] as const;
export type StoreKind = (typeof storeKinds)[number];
export type Store = {
  kind: StoreKind;
  match: "exact" | "overlap" | "point";
  door: number; // mapped entrance on this edge, or -1 when unknown
  anchor?: number; // 0 at a mapped vertex, otherwise a fraction along the edge
  parapet: boolean; // inferred retail shell. Never changes the source height.
};
const places = new WeakMap<number[], Store>();
export const storeAt = (shape: number[]) => places.get(shape);

// Groups 0/1/2 are the baseline, the supplemental outlines and the
// independent settlement pack. Never address a combined array by index.
// A mixture of old and new content leaves the ordinary facade intact.
export function attachStores(
  key: string,
  group: 0 | 1 | 2,
  shapes: number[][],
  data: readonly number[] | null | undefined = survey[
    key as keyof typeof survey
  ]?.[group],
) {
  if (
    !data ||
    data.length < 4 ||
    data.length & 1 ||
    data[0] !== shapes.length ||
    data.length > 2 + shapes.length * 2
  )
    return 0;
  const touched: number[][] = [];
  let previous = -1;
  for (let j = 2; j < data.length; j += 2) {
    const row = data[j],
      tag = data[j + 1];
    if (
      !Number.isInteger(row) ||
      row <= previous ||
      row >= shapes.length ||
      !Number.isInteger(tag) ||
      tag < 1 ||
      tag > 0x400ffff ||
      (tag >>> 16 === 0) !== (((tag >>> 7) & 255) === 0) ||
      (tag & 31) === 0 ||
      (tag & 31) > storeKinds.length ||
      ((tag >> 5) & 3) === 3 ||
      ((tag >> 7) & 255) * 2 >= shapes[row].length ||
      ((tag & 0x8000) !== 0 &&
        (group !== 0 ||
          ((tag >> 5) & 3) !== 0 ||
          (tag & 31) < 3 ||
          (tag & 31) > 5))
    )
      return 0;
    previous = row;
    touched.push(shapes[row]);
  }
  if (fingerprint(touched) !== data[1]) return 0;
  const methods = ["exact", "overlap", "point"] as const;
  touched.forEach((shape, i) => {
    const tag = data[2 * i + 3];
    places.set(shape, {
      kind: storeKinds[(tag & 31) - 1],
      match: methods[(tag >> 5) & 3],
      door: ((tag >> 7) & 255) - 1,
      ...(tag >>> 16 ? { anchor: ((tag >>> 16) - 1) / 1024 } : {}),
      parapet: !!(tag & 0x8000),
    });
  });
  return touched.length;
}

// The building, not a cluster of nearby names, owns the frontage.
// Pick the same facade on repeat visits. A mapped entrance takes
// precedence over the direction estimated from the streets.
export function entranceOn(store: Store, candidate: number, estimate: number) {
  const side = store.door >= 0 ? store.door : estimate;
  return side < 0 || side === candidate;
}

// The centre stays on the mapped entrance, even if the two visible wall
// segments have different lengths. Never mutate the PLATEAU/GSI/OSM ring.
// Use the angle bisector for a split wall. Clip the panel span to the
// available wall and to 16 cm of separation at the outer glass.
export function doorwayStrip(
  store: Store,
  ring: readonly { x: number; y: number }[],
  sign: number,
) {
  const { door: i, anchor: t } = store;
  if (
    i < 0 ||
    i >= ring.length ||
    t === undefined ||
    !(t >= 0 && t < 1) ||
    ring.length < 3
  )
    return;
  const a = ring[i],
    b = ring[(i + 1) % ring.length];
  const x = a.x + (b.x - a.x) * t,
    z = a.y + (b.y - a.y) * t;
  const c = t ? a : ring[(i + ring.length - 1) % ring.length];
  const left = Math.hypot(x - c.x, z - c.y),
    right = Math.hypot(b.x - x, b.y - z);
  if (!(Math.min(left, right) >= 1.6)) return;
  const ux = (x - c.x) / left,
    uz = (z - c.y) / left;
  const vx = (b.x - x) / right,
    vz = (b.y - z) / right;
  if (ux * vx + uz * vz < Math.cos(Math.PI / 20)) return;
  const norm = Math.hypot(ux + vx, uz + vz);
  const nx = (sign * (uz + vz)) / norm,
    nz = (-sign * (ux + vx)) / norm;
  const slope = Math.abs(nx * ux + nz * uz);
  const width =
    2 *
    Math.min(
      Math.min(left, right) * norm * 0.5,
      0.16 / Math.max(slope, 0.0001),
      7.76,
    );
  return { x, z, nx, nz, width };
}
