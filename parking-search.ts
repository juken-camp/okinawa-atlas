import { areaOf } from "./map-state.ts";
import type { Point } from "./explore.ts";
import type { Coord } from "./foot.ts";
import { district, packed } from "./locality.ts";
import { serviceRegion } from "./search-region.ts";
import { separation } from "./commute.ts";

export type ParkSite = [
  source: number | string,
  name: string,
  aliases: string,
  lon: number,
  lat: number,
  pin: "entry" | "area" | "crossing" | "pin" | "civic",
  fee: number,
  spaces: number,
  accessible: number,
  hours: string,
  use: string,
  features: string,
  city: string,
  town: string,
  outLon: number,
  outLat: number,
  landmark?: string,
];
export const evidence = {
  entry: "登録入口",
  crossing: "入口の推定位置",
  area: "敷地の代表点",
  pin: "登録地点",
  civic: "公表地点",
};
const fold = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 96));
export function parkingQuery(input: string) {
  const q = fold(input);
  const parking =
    /(?:駐車場|ちゅうしゃじょう|こいんぱーきんぐ|ぱーきんぐ|こいんぱーく|\bparking(?:\s+lots?)?\b|\bcar\s*parks?\b)/u;
  if (!parking.test(q)) return;
  // Preserve ordinary place names such as parking buildings, companies
  // and unsurveyed facilities for the normal text lookup.
  let rest = q.replace(parking, " ");
  const around = /付近|周辺|近く/.test(rest);
  const filter = (r: RegExp) => {
    const ok = r.test(rest);
    if (ok) rest = rest.replace(r, " ");
    return ok;
  };
  const free = filter(/無料|\bfree\b/u);
  const paid = filter(/有料|\bpaid\b/u);
  const mobility = filter(
    /(?:車(?:いす|椅子)|くるまいす)(?:用)?|\bwheelchair\b/u,
  );
  const allDay = filter(/24時間|\b24h\b/u);
  const publicOnly = filter(/公営/u);
  const electric = filter(/ev充電|ev\b/u);
  rest = rest
    .trim()
    .replace(/(?:の?(?:付近|周辺|近く))?の?$/u, "")
    .trim()
    .replace(/^沖縄県(?=$|\s|[^\s]{1,7}[市町村])/u, "")
    .trim();
  const city = serviceRegion(rest);
  return {
    around,
    free,
    paid,
    mobility,
    allDay,
    publicOnly,
    electric,
    city,
    terms: rest.split(/\s+/u).filter(Boolean),
  };
}
export type ParkQuery = NonNullable<ReturnType<typeof parkingQuery>>;
export type CarPark = {
  point: Point;
  label: string;
  area: string;
  fee: string;
  pin: string;
  origin: string;
  use: string;
  restricted: boolean;
  info: string;
  spaces: number;
  accessible: number;
  open24: boolean;
  municipal: boolean;
  index: string;
};
export type ParkIndex = { sites: CarPark[]; partial: boolean };

export function parkIndex(
  civic: ParkSite[],
  osm: ParkSite[],
  partial = false,
): ParkIndex {
  const sites: CarPark[] = [];
  for (const row of [...civic, ...osm]) {
    const [
      code,
      name,
      aliases,
      lon,
      lat,
      pin,
      tariff,
      spaces,
      accessible,
      hours,
      use,
      features,
      city,
      town,
      outLon,
      outLat,
      landmark,
    ] = row;
    if (
      !Number.isFinite(lon) ||
      !Number.isFinite(lat) ||
      areaOf({ lon, lat }) < 0 ||
      !city ||
      !(pin in evidence)
    )
      continue;
    const area = [city, town].filter(Boolean).join(" ");
    const municipal = typeof code === "string";
    const origin = municipal
      ? code.startsWith("pref")
        ? "沖縄県 2026年"
        : "沖縄市 2025年"
      : "OSM";
    const restricted = municipal && !!use;
    const label =
      name ||
      (landmark
        ? "「" + landmark + "」付近の駐車場"
        : (town || city) + "の駐車場");
    const fee =
      tariff === 1 ? "有料" : tariff === 0 ? "無料の記載" : "料金要確認";
    const info = [
      spaces > 0 ? (municipal ? "普通車" : "収容") + spaces + "台" : "",
      accessible ? "車いす用" + accessible + "台" : "",
      hours,
      features,
      name && landmark ? "目印「" + landmark + "」" : "",
    ]
      .filter(Boolean)
      .join("・");
    const point: Point = {
      kind: "駐車場",
      name: label,
      lon,
      lat,
      vicinity: area,
      amenity: [use, fee, info, evidence[pin], origin]
        .filter(Boolean)
        .join(" ・ "),
    };
    const gate = { lon: outLon, lat: outLat };
    if (
      !municipal &&
      areaOf(gate) === areaOf(point) &&
      separation(gate, point) < 500 &&
      separation(gate, point) > 2
    ) {
      point.carExit = gate;
      point.amenity += " ・ 車の出発は出口側";
    }
    // Both records remain in their respective licensed files. Prefer the
    // official location for the same named site; don't merge entire blocks.
    if (
      !municipal &&
      name &&
      sites.some(
        (r) =>
          r.municipal && r.label === name && separation(r.point, point) < 180,
      )
    )
      continue;
    sites.push({
      point,
      label,
      area,
      fee,
      pin: evidence[pin],
      origin,
      use,
      restricted,
      info,
      spaces,
      accessible,
      open24: hours === "24時間",
      municipal,
      index: fold([label, area, aliases, features].join(" ")),
    });
  }
  return { sites, partial };
}
let pending: Promise<ParkIndex> | undefined;
export function loadParks() {
  return (pending ??= Promise.allSettled([
    packed<ParkSite[]>("municipal-parking"),
    packed<ParkSite[]>("parking-access"),
  ])
    .then(([a, b]) => {
      const partial = a.status !== "fulfilled" || b.status !== "fulfilled";
      if (partial) pending = undefined;
      return parkIndex(
        a.status === "fulfilled" ? a.value : [],
        b.status === "fulfilled" ? b.value : [],
        partial,
      );
    })
    .catch((e) => {
      pending = undefined;
      throw e;
    }));
}

// A name from the ordinary gazetteer carries no evidence of public use.
// Keep all exact matches, including different sites with the same name.
export function namedParks(input: string, matches: Point[]) {
  const key = (s: string) => fold(s).replace(/\s+/gu, "");
  const name = key(input);
  return matches.filter((p) => p.kind === "駐車場" && key(p.name) === name);
}

// Promoting a partial name (e.g. a branch of a chain) would silently
// redirect visitors to the wrong town. Use one unambiguous, exact place.
export function parkAnchor(q: ParkQuery, matches: Point[]) {
  const query = q.terms.join("").replaceAll(" ", "");
  if (q.city || query.length < 2) return;
  const exact = matches.filter(
    (p) =>
      !["住所", "地名", "駐車場", "バス停"].includes(p.kind) &&
      fold(p.name).replaceAll(" ", "") === query,
  );
  const anchor = exact[0];
  if (!anchor || exact.some((p) => separation(p, anchor) > 300)) return;
  return anchor;
}

type ParkAnchor = Coord & { name: string };
export function findParks(
  index: ParkIndex,
  q: ParkQuery,
  centre: Coord,
  anchor?: ParkAnchor,
) {
  const candidates = index.sites.filter((s) => {
    if (
      (q.free && s.fee !== "無料の記載") ||
      (q.paid && s.fee !== "有料") ||
      (q.mobility && !s.accessible) ||
      (q.allDay && !s.open24) ||
      (q.electric && !s.info.includes("EV充電")) ||
      (q.publicOnly && !s.municipal)
    )
      return false;
    if (anchor)
      return (
        !s.restricted &&
        areaOf(anchor) === areaOf(s.point) &&
        separation(anchor, s.point) <= 2000
      );
    if (q.city) return s.area.split(" ")[0] === q.city;
    if (q.terms.length) return q.terms.every((t) => s.index.includes(t));
    return areaOf(centre) < 0 || areaOf(s.point) === areaOf(centre);
  });
  candidates.sort(
    (a, b) =>
      Number(a.restricted) - Number(b.restricted) ||
      separation(a.point, anchor ?? centre) -
        separation(b.point, anchor ?? centre),
  );
  const places = candidates.slice(0, 24).map((s) => {
    const p = { ...s.point };
    if (
      candidates.some(
        (b) => s !== b && s.label === b.label && s.area === b.area,
      )
    )
      p.amenity += " ・ " + p.lat.toFixed(5) + ", " + p.lon.toFixed(5);
    return p;
  });
  const note =
    (index.partial ? "一部の駐車場資料を取得できませんでした。" : "") +
    (anchor
      ? anchor.name + "の半径2 km内（直線の目安）。専用・提携は未確認です。"
      : q.city
        ? q.city + "全域が対象です。距離の上限はありません。"
        : "") +
    (places.length
      ? "料金・開放条件は資料の記載です。空き状況は現地でご確認ください。"
      : "条件に合う駐車場の記録がありません。");
  return { places, note };
}

export type ParkSuggestion = {
  query: string;
  title: string;
  hint: string;
  wider?: ParkAnchor;
};
// Never expand a radius, drop a filter, or relocate to a city by default.
// Only offer a next search when that query actually has usable records.
export function parkingSuggestion(
  index: ParkIndex,
  anchor: ParkAnchor,
  name: string,
  category: string,
): ParkSuggestion | undefined {
  if (index.partial) return;
  const unfiltered = parkingQuery("駐車場")!;
  if (findParks(index, unfiltered, anchor, anchor).places.length) {
    const query = (name ? name + "の" : "") + "近くの駐車場";
    if (query.length <= 200)
      return {
        query,
        title: "条件を外して同じ範囲で探す",
        hint: "条件を外すと、同じ範囲内に記録があります。",
      };
  }
  const city = district(anchor);
  if (!city) return;
  const eligible = { ...index, sites: index.sites.filter((s) => !s.restricted) };
  for (const kind of new Set([category, "駐車場"])) {
    const query = city + " " + kind;
    const filter = parkingQuery(query);
    if (!filter || filter.city !== city) continue;
    if (!findParks(eligible, filter, anchor).places.length) continue;
    const title = city + "全域で探す" + (kind === category ? "" : "（条件なし）");
    return {
      query, title,
      hint: "範囲を広げるには「" + query + "」でお試しください。",
      wider: { name: anchor.name, lon: anchor.lon, lat: anchor.lat },
    };
  }
}

// Count only locations with documented general access. A radius limits
// CPU work; walking and driving distance never come from that circle.
export function parkingCandidates(
  { sites }: ParkIndex,
  from: Coord,
  to: Coord,
) {
  const area = areaOf(to);
  if (area < 0 || areaOf(from) !== area) return [];
  return sites
    .filter(
      (s) =>
        !s.restricted &&
        areaOf(s.point) === area &&
        separation(from, s.point) >= 2,
    )
    .map((s) => ({ site: s, d: separation(to, s.point) }))
    .filter((r) => r.d >= 2 && r.d <= 2000)
    .sort((a, b) => a.d - b.d)
    .slice(0, 16)
    .map((r) => r.site);
}
