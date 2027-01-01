import { branchCaption } from "./branch-search.ts";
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
import { parkingQuery } from "./parking-search.ts";
import { municipality } from "./search-region.ts";

// Require an explicit relation and a complete category. A plain landmark,
// e.g. a market, or a shop named after another place keeps its own identity.
export function aroundQuery(input: string) {
  if (!input || input.length > 200) return;
  const q = input.normalize("NFKC").replace(/\s+/g, " ").trim();
  const jp = /近く|周辺|付近|附近|近辺|ちかく|しゅうへん|ふきん/u.exec(q);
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
  // Municipalities and parking have their own scopes, access rules and
  // ranking. For example “X駐車場” can name a specific parking entrance.
  if (!category || municipality(name) || parkingQuery(q) || exactDestination(q))
    return;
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
  return { at, label: "「" + prefix + label + "」の代表点" };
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
  const { at, label } = centre(query.name, origin, address, missing);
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
