import { neighbourhoods, tidyAddress } from "./address-labels.ts";
import { namedDestination, reviewedDestination } from "./destination-names.ts";
import type { Point } from "./explore.ts";
import { municipality } from "./search-region.ts";

type Site = NonNullable<ReturnType<typeof namedDestination>>;
type Area = { town: string; site?: Site };
type Item = { p: Point; city: string; name: string };

const location = /^(?:沖縄県)?((?:島尻|中頭|国頭|宮古|八重山)郡)?(.{1,5}?[市町村])(.*)$/;
const counties = new Map<string, boolean>();
function validCounty(county: string, city: string) {
  const area = county + city;
  if (!counties.has(area))
    counties.set(area, neighbourhoods.some(p => p.name.startsWith(area)));
  return counties.get(area);
}
const unwrap = (s: string) => s.replace(/^\((.+)\)$/, "$1");
const townKey = (s: string) => s.replace(/^大?字/, "")
  .replace(/([一二三四五六七八九])丁目/g,
    (_, n) => String("〇一二三四五六七八九".indexOf(n)) + "丁目");

// A pasted place and its municipality, in either order. Match the whole
// name and, if supplied, the whole town on the existing representative.
// Never strip a house number or infer a building at a nearby address.
export function venueArea(
  input: string,
  simple: (s: string) => string,
  district: (p: Point) => string,
  landmark: (p: Point) => Point | undefined,
) {
  if (!/[市町村]/.test(input) || input.length > 200 || /〒/.test(input)) return;
  const key = (s: string) => simple(s).replaceAll(" ", "");
  const text = key(tidyAddress(input));
  const areas = new Map<string, Map<string, Area[]>>();
  const titles = new Set<string>();
  const add = (where: string, title: string) => {
    const m = location.exec(unwrap(where));
    if (!m || municipality(m[2]) !== m[2]) return;
    const [, county, city, raw] = m;
    const town = townKey(raw);
    if (raw && (!town || /[\d-]/.test(town.replace(/\d丁目$/, "")))) return;
    if (county && !validCounty(county, city)) return;
    const entries = areas.get(city) ?? new Map<string, Area[]>();
    // Parentheses can delimit the building, or be part of its actual name.
    for (const spelling of new Set([title, unwrap(title)])) {
      const site = namedDestination(spelling);
      const name = site ? key(site.branch?.chain ?? site.name) : spelling;
      titles.add(name);
      const labels = entries.get(name) ?? [];
      labels.push({ town, site });
      entries.set(name, labels);
    }
    areas.set(city, entries);
  };
  // Only small location fragments are considered. Do not run another
  // catalogue search per split or download a separate address file.
  for (let n = 2; n <= Math.min(28, text.length - 2); n++) {
    add(text.slice(0, n), text.slice(n));
    add(text.slice(-n), text.slice(0, -n));
  }
  if (!areas.size) return;
  return ({ p, city, name }: Item) => {
    // Districts can finish after the optional facility index. Recover an
    // empty city only for exact titles, never by proximity or for every row.
    if (!city) {
      if (!titles.has(name.replaceAll(" ", ""))) return;
      city = district(p).split(" ")[0];
    }
    const entries = areas.get(city);
    if (!entries) return;
    const labels = entries.get(name.replaceAll(" ", ""));
    if (!labels) return;
    for (const { town, site } of labels) {
      if (town) {
        const zone = key(district(p));
        if (!zone.startsWith(city) || townKey(zone.slice(city.length)) !== town) continue;
      }
      if (!site) return { p, match: p.kind === "宿泊" };
      if (site.branch) {
        if (p.name !== site.branch.chain || p.kind !== site.kind ||
            p.lon !== site.lon || p.lat !== site.lat || landmark(p) ||
            district(p) !== site.branch.zone) continue;
        return { p: { ...p, name: site.name, amenity: site.branch.note }, match: true };
      }
      if (reviewedDestination(p) === site) return { p, match: true };
    }
  };
}
