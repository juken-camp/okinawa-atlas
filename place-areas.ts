import type { Coord } from "./foot.ts";

export type PlaceDistricts = [string, string, number[]][];

// Exact source coordinates at the spelling used by guide-towns. This store
// cannot assign a nearby shop's address to an arbitrary pin or typed address.
export function facilityKey(lon: number, lat: number) {
  return (
    (Math.round(lon * 1e6) - 120000000) * 100000000 + Math.round(lat * 1e6)
  );
}
export function decodePlaceDistricts(items: PlaceDistricts) {
  const map = new Map<number, { city: string; name: string }>();
  for (const [city, name, points] of items) {
    if (!city || !name || points.length % 2) throw Error("invalid locality");
    const label = { city, name };
    let x = 0,
      y = 0;
    for (let i = 0; i < points.length; i += 2) {
      x += points[i];
      y += points[i + 1];
      if (
        !Number.isInteger(x) ||
        !Number.isInteger(y) ||
        x < 122e6 ||
        x > 133e6 ||
        y < 23e6 ||
        y > 29e6
      )
        throw Error("invalid facility");
      map.set(facilityKey(x / 1e6, y / 1e6), label);
    }
  }
  return (p: Coord) => map.get(facilityKey(p.lon, p.lat));
}
