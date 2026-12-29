import { parseAddress } from "../address-search.ts";
import { catalog, normal } from "../catalog.ts";
import type { Point } from "../explore.ts";

function addressKey(q: string) {
  const a = parseAddress(q);
  if (a) return [a.key, ...(a.chome ? [a.chome] : []), ...a.tail].join("-");
}
const addresses = catalog.map((s) => addressKey(s.address));

// An additional learning centre is a facility, not another high school.
// Keep the main campus identity separate from its host building.
const learningCentres = catalog.flatMap((s) => {
  const center = s.private?.correspondence?.center;
  if (!center) return [];
  const {name,lon,lat,kana} = center;
  const point:Point = {name,lon,lat,kind:"学習センター"};
  const aliases = [name, kana, s.name+"通信制"].map(normal);
  return [{point, aliases}];
});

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
  if (needle.length >= 4) {
    const hits = learningCentres
      .filter(({aliases}) => aliases.some(a=>a.includes(needle)))
      .map(({point}) => point);
    if(hits.length) places=[...hits,...places.filter(p=>!hits.includes(p))];
  }
  const address = addressKey(q);
  const matches = catalog
    .flatMap((s) => {
      const labels = [
        s.name,
        s.short,
        s.contact.kana,
        s.contact.kana + "こうこう",
        s.contact.kana + "高校",
      ].map(clean);
      const rank =
        (address && address === addresses[s.index]) || labels.includes(needle)
          ? 0
          : labels.some((k) => k.startsWith(needle))
            ? 1
            : labels.some((k) => k.includes(needle))
              ? 2
              : 3;
      return rank < 3 ? [{ rank, s }] : [];
    })
    .sort((a, b) => a.rank - b.rank);
  // Keep destination ranking for station, landmark and translated names.
  if (!matches.length) return places.slice(0, limit);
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
