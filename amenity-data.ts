import { packed } from "./locality.ts";

export type EverydayKind =
  "自販機" | "トイレ" | "ポスト" | "水飲み場" | "ベンチ" | "ATM";
export type AmenityRow = [
  kind: EverydayKind,
  lon: number,
  lat: number,
  features: number,
  near: string,
  facing: number,
  inferredFacing?: number,
  appearance?: number,
];

// The same packed OSM points serve search and the street renderer. They
// never enter routing edges, base map labels or the school database.
let nodes: Promise<AmenityRow[]> | undefined;
export function amenityRows() {
  return (nodes ??= packed<AmenityRow[]>("amenities").catch((e) => {
    nodes = undefined;
    throw e;
  }));
}
