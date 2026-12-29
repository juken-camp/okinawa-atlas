import type { Point } from "./explore.ts";
import {
  amenityRows,
  type EverydayKind,
  type AmenityRow,
} from "./amenity-data.ts";
import { serviceRegion } from "./search-region.ts";
import { areaOf } from "./map-state.ts";
import { packed } from "./locality.ts";

type Facility = {
  p: Point;
  flags: number;
  municipal: boolean;
  text: string;
  city?: string;
};
type PublicRow = [
  name: string,
  lon: number,
  lat: number,
  city: string,
  where: string,
  flags: number,
  kana: string,
];
export type Amenities = { items: Facility[]; missing: boolean };
const fold = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
    .replaceAll("沖縄県", "");
const shortcuts: [EverydayKind, RegExp][] = [
  [
    "トイレ",
    /公衆といれ|といれ|お手洗い|おてあらい|(?:公衆)?便所|\b(?:toilets?|restrooms?|wc)\b/u,
  ],
  [
    "自販機",
    /(?:飲料|飲み物|どりんく)?(?:自動販売機|自販機|じはんき)|\bvending(?: machine)?s?\b/u,
  ],
  [
    "水飲み場",
    /給水すぽっと|給水所|みず飲み場|水飲み場|水のみ場|みずのみば|\bdrinking water\b/u,
  ],
  ["ポスト", /郵便ぽすと|郵便差出箱|ぽすと|\b(?:post ?box|mailbox)\b/u],
  ["ATM", /\batm\b/u],
  ["ベンチ", /べんち|\bbench(?:es)?\b/u],
];
const mobility = /車いす|車椅子|くるまいす|\bwheelchair\b/u;
const infant =
  /乳幼児(?:用設備)?|赤ちゃん|おむつ(?:替え|交換)?(?:台)?|べびー(?:しーと)?/u;

type Query = {
  kind: EverydayKind;
  flags: number;
  terms: string[];
  table?: boolean;
  city?: string;
};
export function amenityQuery(s: string): Query | undefined {
  let q = fold(s).trim();
  if (!q) return;
  for (const [kind, re] of shortcuts) {
    const match = re.exec(q);
    if (!match) continue;
    // A shop name containing "post" or "bench" is still an ordinary name.
    const tail = q.slice(match.index + match[0].length);
    if (
      tail &&
      !/^\s/.test(tail) &&
      !(kind === "トイレ" && (mobility.test(tail) || infant.test(tail)))
    )
      continue;
    const table = kind === "トイレ" && /おむつ|べびーしーと/.test(q);
    let flags = 0;
    q = q.replace(re, " ");
    if (kind === "トイレ") {
      if (mobility.test(q)) {
        flags |= 1;
        q = q.replace(mobility, " ");
      }
      if (infant.test(q)) {
        flags |= 2;
        q = q.replace(infant, " ");
      }
      if (flags) q = q.replace(/対応|用設備|設置|利用可|設備あり|あり/g, " ");
    }
    const scope = q
      .trim()
      .replace(/^(?:近く|周辺|付近|nearby|near me)の?$/, "");
    const city = serviceRegion(scope);
    return {
      kind,
      flags,
      table,
      city,
      terms: city ? [city] : scope.split(/\s+/).filter(Boolean),
    };
  }
}

function detail(place: string, flags: number, agency: boolean) {
  return [
    place,
    flags & 1 ? "車いす対応" : "",
    flags & 2 ? (agency ? "乳幼児用設備" : "おむつ交換台") : "",
    agency ? "自治体資料" : "OSM登録地点",
  ]
    .filter(Boolean)
    .join(" ・ ");
}
const dx = (lon: number, x: number) => (lon - x) * 100000;
const dz = (lat: number, y: number) => (lat - y) * 111000;
export function indexAmenities(
  records: AmenityRow[],
  publicRows: PublicRow[],
): Facility[] {
  const items: Facility[] = [];
  for (const [label, lon, lat, city, where, flags, kana] of publicRows) {
    const name = /(便所|トイレ)/.test(label) ? label : label + "のトイレ";
    const info = where.startsWith(label) ? where.slice(label.length) : where;
    const p = {
      name,
      lon,
      lat,
      kind: "トイレ",
      amenity: detail(info, flags, true),
    };
    items.push({
      p,
      flags,
      municipal: true,
      city,
      text: fold(city + " " + label + " " + kana + " " + where),
    });
  }
  // A toilet point and a municipal facility representative are sometimes
  // the same destination. Keep the records separate on disk, prefer the
  // agency location for a near-duplicate. Do not transfer access attributes.
  const authority = items.slice();
  for (const [kind, lon, lat, flags, near] of records) {
    if (
      kind === "トイレ" &&
      authority.some(
        ({ p }) => dx(lon, p.lon) ** 2 + dz(lat, p.lat) ** 2 < 25 ** 2,
      )
    )
      continue;
    const name =
      kind === "自販機"
        ? "飲料自販機"
        : kind === "ポスト"
          ? "郵便ポスト"
          : kind;
    const p = { name, lon, lat, kind, amenity: detail("", flags, false) };
    items.push({ p, flags, municipal: false, text: fold(near) });
    if (near) p.name = near + "付近の" + name;
  }
  return items;
}

let ready: Promise<Amenities> | undefined;
export function loadAmenities() {
  return (ready ??= Promise.allSettled([
    amenityRows(),
    packed<PublicRow[]>("municipal-restrooms"),
  ])
    .then(([a, b]) => {
      const missing = a.status === "rejected" || b.status === "rejected";
      if (missing) ready = undefined;
      return {
        items: indexAmenities(
          a.status === "fulfilled" ? a.value : [],
          b.status === "fulfilled" ? b.value : [],
        ),
        missing,
      };
    })
    .catch((e) => {
      ready = undefined;
      throw e;
    }));
}

export function findAmenities(
  { items, missing }: Amenities,
  query: Query,
  anchor: { lon: number; lat: number },
  area: (p: Point) => string,
  limit = 24,
) {
  const rows: { p: Point; d: number; agency: boolean }[] = [];
  const region = query.terms.length ? -1 : areaOf(anchor);
  for (const { p, flags, text, municipal, city } of items) {
    if (p.kind !== query.kind || (flags & query.flags) !== query.flags)
      continue;
    // A generic infant facility need not be a changing table.
    if (query.table && municipal) continue;
    if (region >= 0 && areaOf(p) !== region) continue;
    const district = area(p);
    if (query.city) {
      if ((city || district.split(" ")[0]) !== query.city) continue;
    } else if (query.terms.length) {
      const words = fold(district) + " " + text;
      if (!query.terms.every((t) => words.includes(t))) continue;
    }
    const d = dx(p.lon, anchor.lon) ** 2 + dz(p.lat, anchor.lat) ** 2;
    const name =
      municipal || text
        ? p.name
        : (district.replace(/^\S+ /, "") || "地図上") + "の" + p.name;
    rows.push({ p: { ...p, name }, d, agency: municipal });
  }
  rows.sort((a, b) => a.d - b.d);
  const places: Point[] = [];
  for (const { p, agency } of rows) {
    // Collapse banks of vending machines, not separate fixtures on opposite
    // sides of a park. Do not coalesce officially distinguished locations.
    if (
      !agency &&
      places.some(
        (t) =>
          t.name === p.name &&
          dx(p.lon, t.lon) ** 2 + dz(p.lat, t.lat) ** 2 < 18 ** 2,
      )
    )
      continue;
    places.push(p);
    if (places.length === limit) break;
  }
  // A row of benches can share both landmark and town. Keep the
  // points distinct even when no network comparison has been requested.
  const identity = (p: Point) => p.name + "\t" + area(p) + "\t" + p.amenity;
  const keys = places.map(identity);
  places.forEach((p, i) => {
    if (keys.indexOf(keys[i]) !== keys.lastIndexOf(keys[i]))
      p.amenity += ` ・ ${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`;
  });
  const type = query.kind === "トイレ";
  const caution = type
    ? "施設の代表点を含みます。開放時間・設備は現地でご確認ください。"
    : query.kind === "水飲み場"
      ? "飲用の可否・利用状況は現地でご確認ください。"
      : "設置・利用状況は現地でご確認ください。";
  return {
    places,
    note: missing
      ? "設備情報の一部を取得できません。再入力で再試行します。" +
        (places.length ? caution : "")
      : places.length
        ? (places.length >= limit ? "候補" + places.length + "件　" : "") +
          caution
        : query.flags
          ? "該当する設備の記載がありません。条件を減らしてお試しください。"
          : region < 0
            ? "この条件の登録地点は見つかりません。"
            : "この地域の登録地点は見つかりません。地名を加えて検索できます。",
  };
}
