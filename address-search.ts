import {
  neighbourhoods,
  parseLabel,
  tidyAddress,
  labelAreas,
  townPoints,
  type Labels,
  type Query,
} from "./address-labels.ts";
import type { Point } from "./explore.ts";
import { publishedFacility } from "./address-facilities.ts";
import { addressMunicipality } from "./search-region.ts";
import { packed } from "./locality.ts";
import { areaOf } from "./map-state.ts";
import offices from "./office-addresses.json" with { type: "json" };

// Geolonia Japanese Addresses v2, CC BY 4.0. See scripts/address-points.py.
// Town name, reading, chome and numbering system are separate: parcel
// numbers and residential block/house numbers are NOT interchangeable.
type Town = [
  city: string,
  area: string,
  kana: string,
  chome: number,
  residential: number,
  batch: number,
  start: number,
  size: number,
];
type Index = { parts: string[]; towns: Town[] };
export type AddressMatches = {
  points: Point[];
  facility?: ReturnType<typeof publishedFacility>;
  fallback?: string;
  campusAddress?: string;
  exclusive?: boolean;
  message?: string;
};

const officeAddresses = new Map(Object.entries(offices));
const digits = "〇一二三四五六七八九十";
const normalize = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
    .replace(/\s/g, "")
    .replace(/大字|字/g, "");

const counties: Record<string, string> = {
  しまじり: "島尻", なかがみ: "中頭", くにがみ: "国頭", みやこ: "宮古", やえやま: "八重山",
};

// Convert only an explicitly labelled number, never a town name or a
// bare sequence of characters. The local index has chome from 1 to 7.
function numberText(s: string) {
  if (s.length === 1) return String(digits.indexOf(s));
  const m = /^([二三四五六七八九]?)十([一二三四五六七八九]?)$/.exec(s);
  if (!m) return s;
  return String((m[1] ? digits.indexOf(m[1]) : 1) * 10 + (m[2] ? digits.indexOf(m[2]) : 0));
}

function countyFits(county: string, key: string) {
  const city = /^[^町村]+[町村]/.exec(key)?.[0];
  return city && neighbourhoods.some((p) => p.name.startsWith(county + city));
}

export function parseAddress(input: string): Query | undefined {
  if (!input || input.length > 200) return;
  const text = tidyAddress(input);
  const label = parseLabel(text);
  if (label) return label;
  const post = /^〒?\s*(\d{3})\s*(?:-\s*)?(\d{4})[\s,]*(?=[ぁ-んァ-ヶ一-龠])/.exec(text);
  // Let Japanese street addresses with an Okinawa-specific 8xxx
  // organisation suffix through without requiring the postal table.
  const zip =
    post && !(post[2].startsWith("8") && /^90[0-7]$/.test(post[1]))
      ? post[1] + post[2]
      : undefined;
  const body = post ? text.slice(post[0].length) : text;
  // Spaces between numbers separate components. Deleting them turns
  // "1丁目 1 1" into block 11 and can return a different address.
  const line = normalize(body.replace(/(\d)\s+(?=\d)/g, "$1-"));
  const prefix = /^(?:(?:沖縄|おきなわ)(?:県|けん))?(?:(島尻|中頭|国頭|宮古|八重山|しまじり|なかがみ|くにがみ|みやこ|やえやま)(?:郡|ぐん))?/.exec(line)!;
  const county = prefix[1] && (counties[prefix[1]] ?? prefix[1]) + "郡";
  const cleaned = addressMunicipality(line.slice(prefix[0].length))
    .replace(
      /(^|[^\d一二三四五六七八九十])([一二三四五六七八九十]+)(?=丁目|番|号)/g,
      (_, before, n) => before + numberText(n),
    )
    .replace(/(\d)ちょうめ/g, "$1丁目")
    .replace(/(\d)ばんち?/g, "$1番")
    .replace(/(\d)ごう/g, "$1号")
    .replace(/(\d)[ー–‐−‑―－—の]/g, "$1-")
    .replace(/(\d)(?:番地?|号)の?/g, "$1-")
    .replace(/-$/, "");
  const m =
    /^([^0-9]{1,42}?)(?:(\d{1,2})丁目-?)?(\d{1,6}(?:-\d{1,6}){0,3})$/.exec(
      cleaned,
    );
  if (!m) {
    const area = zip && /^([^0-9]{1,42}?)(?:(\d{1,2})丁目)?$/.exec(cleaned);
    return area && (!area[2] || +area[2])
      ? { key: area[1], chome: area[2] ? +area[2] : undefined, tail: [], zip, county }
      : undefined;
  }
  const tail = m[3].split("-").map(Number);
  if (tail.includes(0) || (m[2] && !Number(m[2]))) return;
  const q: Query = { key: m[1], chome: m[2] ? +m[2] : undefined, tail, zip };
  // Ordinary addresses canonically omit a matching county. Retain an
  // inconsistency for lookup to reject, and any county on a postal check.
  if (county && (zip || !countyFits(county, q.key))) q.county = county;
  return q;
}

// A business code never supplies a missing municipality, town or number.
// Validate the entire typed street before reusing the ordinary number lookup.
function matchingOffice(table: Labels, q: Query, office: string) {
  if (!q.tail.length || (!q.city && q.county && !office.startsWith(q.county)))
    return;
  const names = q.city ? labelAreas(table, q) : [q.key];
  if (names.length !== 1) return;
  const street = office.split("郡").at(-1)!;
  const expected = q.chome ? street : street.replace("丁目", "-");
  const typed = names[0] + (q.chome ? q.chome + "丁目" : "") + q.tail.join("-");
  if (typed === expected) return parseAddress(street);
}

function matchesName(t: Town, q: Query) {
  const [city, area, kana] = t;
  if (q.city && city !== q.city) return;
  const key =
    q.key.startsWith(city) && q.key !== city ? q.key.slice(city.length) : q.key;
  if (normalize(area) !== key) {
    const reading = normalize(kana);
    // The second アザ in チネンアザアザマ is part of 安座真.
    if (
      reading !== key &&
      !(area.includes("字") && reading.replace("あざ", "") === key)
    )
      return;
  }
  return true;
}

function numbers(t: Town, q: Query) {
  if (!matchesName(t, q)) return;
  const chome = t[3];
  if (q.chome && chome !== q.chome) return;
  if (chome && !q.chome && chome !== q.tail[0]) return;
  if (!chome && q.chome) return;
  const tail = chome && !q.chome ? q.tail.slice(1) : q.tail;
  if (tail.length && tail.length <= 3) return tail;
}

function decode(t: Town, tail: number[], data: Uint8Array): Point[] {
  const [city, area, , chome, residential, , start, length] = t;
  let at = start,
    a = 0,
    b = 0,
    lon = 0,
    lat = 0;
  const end = start + length;
  if (end > data.length) throw Error("住所データの長さが一致しません");
  const next = () => {
    let value = 0;
    for (let shift = 0; shift <= 28 && at < end; shift += 7) {
      const n = data[at++];
      value |= (n & 127) << shift;
      if (n < 128) return value;
    }
    throw Error("住所データの読み取りに失敗しました");
  };
  const delta = (n: number) => (n >>> 1) ^ -(n & 1);
  const found: Point[] = [];
  while (at < end) {
    const advance = next();
    if (advance) b = 0;
    a += advance;
    b += next();
    const c = next();
    lon += delta(next());
    lat += delta(next());
    if (a > tail[0] || (a === tail[0] && b > tail[1])) break;
    if (
      a !== tail[0] ||
      (tail.length > 1 && b !== tail[1]) ||
      (tail.length > 2 && c !== tail[2])
    )
      continue;
    const suffix = residential
      ? a + "番" + b + "号" + (c ? "-" + c : "")
      : [a, b, c].filter(Boolean).join("-");
    const p = {
      name: city + area + (chome ? chome + "丁目" : "") + suffix,
      lon: lon / 1e5,
      lat: lat / 1e5,
      kind: residential ? "住居表示" : "地番",
    };
    if (areaOf(p) < 0) throw Error("地図の範囲外です");
    // A parent parcel may also have subparcels. Never auto-select a child.
    if (tail.length === (c ? 3 : b ? 2 : 1)) return [p];
    found.push(p);
    if (found.length >= 6) break;
  }
  return found;
}

async function fetchPart(id: string) {
  if (!/^[0-9a-f]{12}$/.test(id)) throw Error("住所ファイルの識別子が不正です");
  const r = await fetch("./addresses/" + id + ".bin");
  if (!r.ok || !r.body) throw Error("番地情報");
  return new Uint8Array(
    await new Response(
      r.body.pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer(),
  );
}

export function addressBook(
  loadIndex = () => packed<Index>("addresses/index"),
  loadPart = fetchPart,
  loadLabels = () => packed<Labels>("address-labels"),
) {
  let labels: Promise<Labels> | undefined;
  let index: Promise<Index> | undefined;
  const recent = new Map<string, Promise<Uint8Array>>();
  const getIndex = () =>
    (index ??= loadIndex().catch((err) => {
      index = undefined;
      throw err;
    }));
  function get(id: string) {
    let part = recent.get(id);
    if (!part) {
      part = loadPart(id).catch((err) => {
        if (recent.get(id) === part) recent.delete(id);
        throw err;
      });
      if (recent.size >= 4) recent.delete(recent.keys().next().value!);
      recent.set(id, part);
    }
    return part;
  }
  return async function lookup(q: Query): Promise<AddressMatches> {
    // Organisation codes cannot override a street. For neighbourhood
    // codes, check both languages against the same list of postal areas.
    if (!q.city && q.county && !countyFits(q.county, q.key))
      return { points: [], exclusive: true, message: "郡名と町村名をご確認ください。" };
    let areas: string[] | undefined;
    if (q.city || q.zip) {
      const table = await (labels ??= loadLabels().catch((err) => {
        labels = undefined;
        throw err;
      }));
      // A postcode can constrain the municipality even for a name like
      // 真栄里, which occurs in both Ishigaki and Itoman.
      const postal = q.zip
        ? labelAreas(table, { key: "", tail: [], zip: q.zip })
        : [];
      if (q.zip && !postal.length && !(q.city && q.zip[3] === "8")) {
        const office = officeAddresses.get(q.zip);
        if (office) {
          const street = matchingOffice(table, q, office);
          if (street && !street.zip) return lookup(street);
          return {
            points: [],
            message: "事業所の郵便番号と、市町村名から番地までの住所を確認してください。",
          };
        }
        return {
          points: [],
          message:
            "町域の郵便番号が見つかりません。番号を外し、住所や施設名で検索してください。",
        };
      }
      if (q.city) {
        areas = labelAreas(table, q);
        if (areas.length !== 1) {
          if (!q.tail.length && !q.zip) return { points: [] }; // e.g. an English POI
          return {
            points: [],
            message: "町名・市町村名のつづりを確認してください。",
          };
        }
        if (postal.length && !postal.includes(areas[0])) areas = [];
      } else {
        areas = q.key ? labelAreas(table, q) : postal;
        if (!areas.length && /[ぁ-ん]/.test(q.key)) {
          const { towns } = await getIndex();
          areas = [
            ...new Set(
              towns.flatMap((t) => {
                const name = t[0] + normalize(t[1]);
                return postal.includes(name) && matchesName(t, q) ? [name] : [];
              }),
            ),
          ];
        }
      }
      if (!areas.length)
        return {
          points: [],
          message: "郵便番号と町名が一致しません。住所をご確認ください。",
        };
      if (!q.tail.length) {
        const points = townPoints(areas, q.chome);
        return {
          points,
          message: points.length
            ? "町名・丁目の代表点を表示。番地や入口は地図でご確認ください。"
            : "該当する丁目が見つかりません。地図で位置を指定できます。",
        };
      }
      if (areas.length !== 1)
        return {
          points: [],
          message: "郵便番号に複数の町域が含まれます。町名を追加してください。",
        };
      q = { ...q, key: areas[0] };
    }
    const { parts, towns } = await getIndex();
    const matches = towns.flatMap((t) => {
      const tail = numbers(t, q);
      return tail ? [{ t, tail }] : [];
    });
    if (!matches.length)
      return areas
        ? {
            points: townPoints(areas, q.chome),
            message: "番地が見つかりません。地図で位置を指定できます。",
          }
        : { points: [] };
    if (matches.length > 4)
      return {
        points: [],
        message: "同じ町名が複数あります。市町村名を追加してください。",
      };
    const results = await Promise.all(
      matches.map(async ({ t, tail }) =>
        decode(t, tail, await get(parts[t[5]])),
      ),
    );
    const points = results.flat();
    const [city, area, , chome] = matches[0].t;
    const fallback =
      matches.length === 1
        ? city + area + (chome ? chome + "丁目" : "")
        : q.key;
    const result: AddressMatches = { points };
    // A campus missing from the numbered data may have a maintained
    // address. Require a municipality and a single town spelling across
    // all matches. Keep chome and any subparcel exactly as entered.
    const town = city + normalize(area);
    if (q.key.startsWith(city) && q.key !== town &&
        matches.every(({ t }) => t[0] + normalize(t[1]) === town)) {
      result.campusAddress = town + (q.chome ? q.chome + "丁目" : "") + q.tail.join("-");
    }
    return points.length
      ? result
      : {
          ...result,
          fallback: areas ? undefined : fallback,
          message: "該当する番地がありません。地図で位置を指定できます。",
        };
  };
}

const lookup = addressBook();

export const addressCaption = (kind: string) =>
  kind === "住所"
    ? "町名・丁目の代表点"
    : kind === "住居表示"
      ? "住所の参考位置・入口は地図で確認"
      : kind === "地番"
        ? "土地の参考位置・建物の入口と異なる場合あり"
        : "";

// Each dialog has its own generation counter. A slow download must never
// replace results for newer input, even when the POI index also finishes.
export function addressInput(
  input: HTMLInputElement,
  render: (m: AddressMatches) => void,
  // An explicit proximity query may contain a numbered address. Keep
  // cancellation and freshness tied to the *whole* field, not the address.
  address = (query: string) => query,
) {
  let last = "",
    generation = 0,
    timer = 0;
  let state: AddressMatches = { points: [] };
  return function update() {
    if (!input.isConnected) return;
    const key = input.value.trim();
    if (key !== last) {
      last = key;
      const token = ++generation;
      window.clearTimeout(timer);
      state = { points: [] };
      const text = address(key);
      const q = parseAddress(text);
      if (q) {
        const facility = publishedFacility(text, q);
        const exclusive = !!(q.zip || (q.city && q.tail.length) || facility);
        // Separated digits are not independent POI search terms.
        const spaced = !!q.tail.length && /\d\s+\d/.test(tidyAddress(text));
        state.exclusive = exclusive || spaced;
        state.message = q.tail.length ? "番地を確認中…" : "町名を確認中…";
        timer = window.setTimeout(async () => {
          if (!input.isConnected || input.value.trim() !== key) return;
          const result = await lookup(q)
            .then((found): AddressMatches => {
              if (!facility || found.points.some((p) => p.kind !== "住所"))
                return found;
              const { city, town, chome } = facility;
              const here = townPoints([city + town], chome);
              const others = !q.city && !q.zip && !found.fallback
                ? townPoints([city + town])
                : found.points;
              return {
                points: [...new Set([...here, ...others])],
                facility,
                fallback: found.fallback,
              };
            })
            .catch((): AddressMatches => ({
              points: [],
              message: "住所を取得できません。地図でも指定できます。",
            }));
          if (
            token === generation &&
            input.isConnected &&
            input.value.trim() === key
          ) {
            state = {
              ...result,
              exclusive: exclusive || !!result.exclusive ||
                !!((q.city || spaced) && result.points.length),
            };
            render(state);
          }
        }, 145);
      }
    }
    render(state);
  };
}
