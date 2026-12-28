import { catalog, normal } from "../catalog.ts";
import type { Point } from "../explore.ts";

// Give the school's maintained coordinates priority over similarly named
// POIs. Preserve adjacent bus stops, e.g. "首里高校前".
export function includeCampuses(
  q: string,
  places: Point[],
  limit = 24,
): Point[] {
  const clean = (name: string) =>
    normal(name)
      .replace(/^沖縄県立/, "")
      .replace(/^県立/, "")
      .replace(/^私立/, "");
  const needle = clean(q);
  if (!needle) return places;
  const matches = catalog
    .flatMap((s) => {
      const labels = [
        s.name,
        s.short,
        s.contact.kana,
        s.contact.kana + "こうこう",
        s.contact.kana + "高校",
      ].map(clean);
      const rank = labels.includes(needle)
        ? 0
        : labels.some((k) => k.startsWith(needle))
          ? 1
          : labels.some((k) => k.includes(needle))
            ? 2
            : 3;
      return rank < 3 ? [{ rank, s }] : [];
    })
    .sort((a, b) => a.rank - b.rank);
  const schools: Point[] = matches
    .slice(0, Math.max(4, Math.floor(limit / 3)))
    .map(({ s }) => ({
      lon: s.lon,
      lat: s.lat,
      school: s.index,
      name: s.name,
      kind: s.isPrivate ? "私立" : "県立",
    }));
  const fromMap = places.filter(
    (p) =>
      !schools.some(
        (s) => clean(s.name) === clean(p.name) && p.kind !== "バス停",
      ),
  );
  const first = fromMap.filter((p) => clean(p.name) === needle);
  return [
    ...schools.filter((p) => clean(p.name) === needle),
    ...first,
    ...schools.filter((p) => clean(p.name) !== needle),
    ...fromMap.filter((p) => !first.includes(p)),
  ].slice(0, limit);
}
