import { separation } from "./commute.ts";
import { normal } from "./catalog.ts";
import type { Point } from "./explore.ts";
import { areaOf } from "./map-state.ts";

// Explicit opt-in only, no passive search or position history. Home, GPS
// and campus points (including local corrections) have separate lifetimes.
export type SavedPlace = { point: Point; alias: string };
export const placeLimit = 20;
export const aliasLimit = 28;
export const placeKey = (p: Point) => p.lat.toFixed(6) + "," + p.lon.toFixed(6);
const reserved = new Set(["自宅", "現在地", "学校側の指定点"]);
const validText = (value: unknown, limit: number): value is string =>
  typeof value === "string" &&
  !!value.trim() &&
  value.length <= limit &&
  !/[\u0000-\u001f\u007f]/u.test(value);
export function canBookmark(p: unknown): p is Point {
  if (!p || typeof p !== "object") return false;
  const item = p as Point;
  return (
    Number.isFinite(item.lat) &&
    Number.isFinite(item.lon) &&
    areaOf(item) >= 0 &&
    validText(item.name, 256) &&
    validText(item.kind, 40) &&
    !reserved.has(item.kind) &&
    item.school == null &&
    (item.ref == null || validText(item.ref, 160))
  );
}
export function cleanAlias(value: string) {
  return value
    .replace(/[\u0000-\u001f\u007f]/gu, " ")
    .trim()
    .slice(0, aliasLimit)
    .replace(/[\uD800-\uDBFF]$/, "");
}
function fields({ name, kind, lat, lon, ref, carExit }: Point) {
  // Save only a nearby parking exit. Discard unverified keys, far-away
  // points or a malformed favourite read from an older storage version.
  const entry = { lon, lat };
  const exit =
    kind === "駐車場" &&
    carExit &&
    Number.isFinite(carExit.lon) &&
    Number.isFinite(carExit.lat) &&
    areaOf(carExit) === areaOf(entry) &&
    separation(carExit, entry) < 500
      ? { carExit: { lon: carExit.lon, lat: carExit.lat } }
      : {};
  return { name, kind, lat, lon, ...(ref ? { ref } : {}), ...exit };
}

export function decodeBook(raw: unknown): SavedPlace[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const places: SavedPlace[] = [];
  for (const entry of raw.slice(0, placeLimit)) {
    if (!canBookmark(entry?.point) || typeof entry.alias !== "string") continue;
    const key = placeKey(entry.point);
    if (seen.has(key)) continue;
    seen.add(key);
    places.push({ point: fields(entry.point), alias: cleanAlias(entry.alias) });
  }
  return places;
}

// An alias can exactly match a different venue at the same coordinate.
// Remember display-only aliases on the returned objects, never on disk.
const renamed = new WeakSet<Point>();
export const renamedBookmark = (p: Point) => renamed.has(p);

// Keep the original facility or address name for editing and searching.
// Display labels never decide whether a point is a facility or a stop.
export function bookmarked({ point, alias }: SavedPlace): Point {
  const displayed = { ...fields(point), name: alias || point.name };
  if (displayed.name !== point.name) renamed.add(displayed);
  return displayed;
}
export function findSaved(places: SavedPlace[], key: string) {
  return places.find(({ point }) => placeKey(point) === key);
}
export function matchingPlaces(places: SavedPlace[], query: string) {
  const q = normal(query);
  return q
    ? places.filter(({ point, alias }) =>
        [point.name, alias, point.kind].some((v) => normal(v).includes(q)),
      )
    : places;
}
export function putPlace(places: SavedPlace[], point: Point, alias: string) {
  if (!canBookmark(point)) return;
  const key = placeKey(point),
    existing = findSaved(places, key);
  if (!existing && places.length >= placeLimit) return;
  const item = {
    point: fields(existing?.point ?? point),
    alias: cleanAlias(alias),
  };
  return [item, ...places.filter((p) => placeKey(p.point) !== key)];
}
