import { branchCaption, branchQuery } from "./branch-search.ts";
import { parseAddress, type AddressMatches } from "./address-search.ts";
import {
  amenityQuery,
  findAmenities,
  type Amenities,
} from "./amenity-search.ts";
import { normal } from "./catalog.ts";
import { coordinateSearch } from "./coordinates.ts";
import { includeCampuses } from "./drive/places.ts";
import {
  categoryPlaces,
  distance,
  exactDestination,
  placeCategory,
  placeDistrict,
  uniquePlace,
  type Point,
} from "./explore.ts";
import type { Coord } from "./foot.ts";
import { areaOf } from "./map-state.ts";
import { pairedFacility } from "./paired-facility.ts";
import { campusAddress } from "./campus-address.ts";
import {
  findParks,
  parkingQuery,
  parkingSuggestion,
  type ParkIndex,
  type ParkSuggestion,
} from "./parking-search.ts";
import { municipality } from "./search-region.ts";

// Require an explicit relation and a complete category. A plain landmark,
// e.g. a market, or a shop named after another place keeps its own identity.
function relation(input: string) {
  if (!input || input.length > 200) return;
  const q = input.normalize("NFKC").replace(/\s+/g, " ").trim();
  const jp =
    /^(?:この(?:辺り?|へん|あたり)|ここら(?:辺|へん))(?=の|にある|\s)/u.exec(q) ??
    /近く|周辺|付近|附近|近辺|ちかく|しゅうへん|ふきん/u.exec(q);
  let name = "",
    category = "";
  if (jp) {
    name = q.slice(0, jp.index).trim();
    if (name !== "この") name = name.replace(/の$/, "").trim();
    category = q
      .slice(jp.index + jp[0].length)
      .trim()
      .replace(/^(?:の|にある)/, "")
      .trim();
    if (!category) [category, name] = [name, ""];
    if (name === "この" || name === "ここ") name = "";
  } else {
    const en = /^nearby (.+)$|^(.+?) (?:near(?:by)?|around)(?: (.+))?$/i.exec(
      q,
    );
    if (!en) return;
    category = en[1] ?? en[2];
    name = en[3] ?? "";
    if (/^me$/i.test(name)) name = "";
  }
  if (!category || municipality(name) || exactDestination(q)) return;
  return { q, name, category };
}

// “X駐車場” can be a named lot. Only a complete category with an
// explicit spatial relation inherits the endpoint / map-centre switch.
export function parkingAroundQuery(input: string) {
  const parts = relation(input);
  if (!parts) return;
  const parking = parkingQuery(parts.category);
  if (!parking || parking.city || parking.around || parking.terms.length) return;
  return { name: parts.name, category: parts.category, parking };
}

export function aroundQuery(input: string) {
  const parts = relation(input);
  if (!parts || parkingQuery(parts.q)) return;
  const { q, name, category } = parts;
  const service = amenityQuery(category.replace(/^atms$/i, "ATM"));
  const kind = service?.kind ?? placeCategory(category);
  if (!kind || service?.terms.length || uniquePlace(q)) return;
  return { name, kind, service };
}
type Around = NonNullable<ReturnType<typeof aroundQuery>>;

// addressBook also offers descendants of a parcel and town representatives.
// Neither is a safe replacement for a missing number, even with one result.
function exactNumber(name: string, address: AddressMatches) {
  const q = parseAddress(name);
  if (!q?.tail.length || address.points.length !== 1) return;
  const p = address.points[0];
  if (p.kind !== "住居表示" && p.kind !== "地番") return;
  const city = /^.+?[市町村]/u.exec(p.name)?.[0];
  if (!q.city && !q.zip && (!city || !q.key.startsWith(city))) return;
  const found = parseAddress(p.name);
  if (!found) return;
  const numbers = (a: typeof found) =>
    [a.chome, ...a.tail].filter(Boolean).join("-");
  if (numbers(q) === numbers(found)) return p;
}

function centre(
  name: string,
  origin: Point | Coord,
  address: AddressMatches,
  missing: boolean,
) {
  if (!name)
    return { at: origin, label: "kind" in origin ? "選択地点" : "地図の中心" };
  const pin = coordinateSearch(name);
  if (pin) return { at: pin.points[0], label: "指定した座標" };
  const schoolSite = campusAddress(name);
  if (schoolSite !== undefined)
    return schoolSite
      ? { at: schoolSite, title: schoolSite.name, label: "「" + schoolSite.name + "」の代表点" }
      : { at: undefined, label: "" };
  if (parseAddress(name)?.tail.length)
    return { at: exactNumber(name, address), label: "指定した番地の参考位置" };
  const school = normal(name).replace(/^沖縄県立/, "県立");
  const campus = includeCampuses(name, []).find(
    (p) =>
      p.school != null &&
      (normal(p.name) === school || p.kind + normal(p.name) === school),
  );
  // Do not infer uniqueness while an optional list of branches is missing.
  const at =
    campus ??
    (!missing && !placeCategory(name) ? uniquePlace(name) : undefined);
  if (!at) return { at, label: "" };
  const city = placeDistrict(at).split(" ")[0];
  const prefix = city && name.includes(city) && !at.name.includes(city) ? city + " " : "";
  const label = [at.name, branchCaption(at)].filter(Boolean).join(" ");
  return { at, label: "「" + prefix + label + "」の代表点", title: prefix + label };
}

const mismatchedPair = "施設名と住所の組み合わせを確認できません。施設名か住所だけでお試しください。";

// Resolve an explicit name/address pair against the same unique facility
// for parking and all other nearby categories, never the parcel centroid.
function pairedCentre(
  name: string,
  origin: Point | Coord,
  address: AddressMatches,
  missing: boolean,
) {
  const pair = pairedFacility(name);
  if (pair === null) return null;
  const site = centre(pair?.name ?? name, origin, address, missing);
  const { at } = site;
  if (pair && at && (!("kind" in at) || at.kind !== pair.kind || at.name !== pair.name ||
      at.lon !== pair.lon || at.lat !== pair.lat))
    return { ...site, at: undefined };
  return site;
}

export function findParkingAround(
  query: NonNullable<ReturnType<typeof parkingAroundQuery>> & { keyword?: string },
  origin: Point | Coord,
  address: AddressMatches,
  index: ParkIndex,
  missing: boolean,
  reference?: string,
): { places: Point[]; note: string; at?: Coord; next?: ParkSuggestion } {
  const { name, parking } = query;
  const site = pairedCentre(name, origin, address, missing);
  if (!site) return { places: [], note: mismatchedPair };
  const { at } = site;
  if (
    !at ||
    // Only unique terminals, never ordinary platforms, may act as
    // named bus landmarks. A manually selected stop is already a point.
    (name && "kind" in at &&
      (["地名", "住所", "駐車場"].includes(at.kind) ||
        (at.kind === "バス停" && !at.name.endsWith("バスターミナル"))))
  )
    return {
      places: [],
      note: missing
        ? "施設の一部を読み込めず、基準点を確認できません。"
        : branchQuery(name)
          ? "店舗を特定できません。店名と支店名を入力するか、別の目印を指定してください。"
          : "地点を特定できません。市町村名・支店名を添えるか、番地まで入力してください。",
    };
  if (areaOf(at) < 0)
    return { places: [], note: "対応地域の地点を指定してください。" };
  const title = (!name && reference) || site.title || site.label;
  const anchor = { ...at, name: title };
  const result = findParks(index, parking, at, anchor);
  if (result.places.length) return { ...result, at };
  if (index.partial)
    return { places: [], note: "駐車場資料の一部を取得できません。もう一度検索してください。" };
  // Removing a filter must preserve an explicitly requested endpoint.
  const next = parkingSuggestion(index, anchor, query.keyword ?? name, query.category);
  const note = title + "の半径2 km内（直線の目安）に、条件に合う駐車場の記録がありません。" +
    (next ? "" : "市町村名と「駐車場」で範囲を指定できます。");
  return { ...result, note, at, next };
}

const radius = 800;
export function findAround(
  query: Around,
  origin: Point | Coord,
  address: AddressMatches,
  catalog: Amenities | undefined,
  missing: boolean,
  reference?: string,
) {
  const site = pairedCentre(query.name, origin, address, missing);
  if (!site) return { places: [], note: mismatchedPair };
  const { at, label } = site;
  if (at && areaOf(at) < 0)
    return { places: [], note: "対応地域の地点を指定してください。" };
  if (!at)
    return {
      places: [],
      note: missing
        ? "施設の一部を読み込めず、基準点を確認できません。"
        : "地点を特定できません。市町村名・支店名を添えるか、番地まで入力してください。",
    };
  const inside = (p: Point) =>
    areaOf(p) === areaOf(at) && distance(at, p) <= radius;
  const anchor = !query.name && reference ? reference : label;
  const scope = anchor + "から半径" + radius + "m（直線）";
  if (query.service) {
    if (!catalog)
      return { places: [], note: "設備情報を取得できませんでした。" };
    const items = catalog.items.filter(
      ({ p }) => p.kind === query.kind && inside(p),
    );
    const found = findAmenities(
      { ...catalog, items },
      query.service,
      at,
      placeDistrict,
    );
    if (!found.places.length && !catalog.missing) {
      const target = query.service.flags ? "条件を満たす設備の記載" : "該当する登録地点";
      return { places: [], note: scope + "以内に" + target + "はありません。" };
    }
    return { places: found.places, note: scope + "。" + found.note, at };
  }
  // Keep the original records. In particular, automatic station access
  // and road-time comparisons use the identity of the selected point.
  const places = categoryPlaces(query.kind, inside)
    .sort((a, b) => distance(at, a) - distance(at, b))
    .slice(0, 24);
  return {
    places,
    at,
    note:
      scope +
      (missing
        ? "。一部の施設情報を取得できませんでした。"
        : places.length
          ? "。実際の道のりとは異なります。"
          : "以内に該当する登録地点はありません。"),
  };
}
