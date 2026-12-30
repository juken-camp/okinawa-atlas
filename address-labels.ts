import centres from "./addresses.json" with { type: "json" };
import type { Point } from "./explore.ts";
import { areaOf } from "./map-state.ts";
import { municipality } from "./search-region.ts";

// This optional dictionary contains names only. English input is resolved
// to exactly one municipality and town before the usual number lookup.
export const neighbourhoods = centres.map(([name, lon, lat]) => ({
  name: String(name),
  lon: Number(lon),
  lat: Number(lat),
  kind: "住所",
}));
type Area = [town: string, words: string, zip: string];
export type Labels = [city: string, county: string, areas: Area[]][];
export type Query = {
  key: string;
  chome?: number;
  tail: number[];
  city?: string;
  county?: string;
  zip?: string;
};

export function tidyAddress(raw: string) {
  return raw
    .normalize("NFKC")
    .replace(/[\u200b\u200e\u200f\u2060\ufeff]/g, "")
    .replace(/[‐‑‒–—―−﹣－]/g, "-")
    .replace(/、/g, ",")
    .trim()
    .replace(/^(?:日本(?:国)?|Japan)(?:\s*,\s*|\s+|(?=〒))/i, "");
}

function cityOf(text: string) {
  // Municipality suffixes are meaningful. A bare "Okinawa" can denote
  // the prefecture, so require an explicit city or a second prefecture.
  const m = /^([a-z]+)(?:[ -](shi|cho|chou|son|city|town|village))?$/.exec(
    text,
  );
  if (!m) return;
  const city = municipality(m[1] === "okinawa" && m[2] ? "okinawa city" : m[1]);
  if (!city || !m[2]) return city;
  const suffix = /^(?:shi|city)$/.test(m[2])
    ? "市"
    : /^(?:chou?|town)$/.test(m[2])
      ? "町"
      : "村";
  return city.endsWith(suffix) ? city : undefined;
}

const zipTail = /[, ](?:〒\s*|jp-?)?(90[0-7])-?(\d{4})$/;
const zipHead = /^(?:〒\s*|jp-?)?(90[0-7])-?(\d{4})(?:,| (?=\d))/;
const country = /[, ]japan$/;
export function parseLabel(text: string): Query | undefined {
  const code = /^(?:〒\s*|JP-?)?(90[0-7])-?(\d{4})$/i.exec(text);
  if (code) return { key: "", tail: [], zip: code[1] + code[2] };
  if (!/[a-z]/i.test(text) || (!text.includes(",") && !/\d/.test(text)))
    return;
  const norm = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\u0304/g, "")
    .replace(/\s+/g, " ")
    .replace(/ *, */g, ",")
    .replace(country, "");
  const head = zipHead.exec(norm), end = zipTail.exec(norm);
  if (head && end) return;
  const zip = head ?? end;
  let body = norm.replace(zipHead, "").replace(zipTail, "").replace(country, "");

  // Work inwards from known suffixes. This preserves multi-word town
  // names such as Hirara Nishizato when a pasted address has no commas.
  const prefecture = /[, ]okinawa(?:[ -](?:ken|prefecture|pref\.?))?$/.exec(body);
  if (prefecture) body = body.slice(0, prefecture.index);
  const district = /[, ]([a-z]+)[ -](?:gun|district|county)$/.exec(body);
  if (district) body = body.slice(0, district.index);
  const town = /([, ])([a-z]+(?:[ -](?:shi|cho|chou|son|city|town|village))?)$/.exec(body);
  if (!town) return;
  const city = town[2] === "okinawa" && prefecture ? "沖縄市" : cityOf(town[2]);
  if (!city) return;

  const fields = body.slice(0, town.index).split(",");
  if (fields.length > 2 || fields.some(s => !s)) return;
  let first = fields.join(" ").replace(/ *- */g, "-");
  // Both "1-1-1 Izumizaki" and "Izumizaki 1-1-1" name one number.
  const reversed = /^([a-z][a-z '-]*?) (\d.*)$/.exec(first);
  if (reversed) first = reversed[2] + " " + reversed[1];
  // Keep pasted groups such as "1 1 1" separate after removing any
  // postal code and resolving the municipality.
  first = first.replace(/(\d) +(?=\d)/g, "$1-");
  // Preserve an explicit chome. "9-1 Mihama" is a parcel whereas
  // "1 Chome-1-1 Mihama" is in the separate numbered neighbourhood.
  const line =
    /^(?:(\d{1,2})[ -]?chou?me[ -])?(\d{1,6}(?:-\d{1,6}){0,3}) ([a-z][a-z '-]*)$/.exec(
      first,
    );
  // Without a number, still require the comma before the municipality.
  // Avoid turning a facility name such as "Naha Main Place" into an address.
  if (!line && (town[1] !== "," || !/^[a-z][a-z '-]*$/.test(first))) return;
  const tail = line ? line[2].split("-").map(Number) : [];
  if (tail.includes(0) || (line?.[1] && (!+line[1] || tail.length > 3))) return;
  const key = (line ? line[3] : first)
    .replace(/(?:^|[ -])(?:oo?)?aza(?=[ -])/g, "")
    .replace(/[ '-]/g, "");
  return {
    city,
    county: district?.[1],
    zip: zip ? zip[1] + zip[2] : undefined,
    key,
    chome: line?.[1] ? +line[1] : undefined,
    tail,
  };
}

export function labelAreas(labels: Labels, q: Query) {
  const matches: string[] = [];
  for (const [city, county, areas] of labels) {
    if (q.city && (q.city !== city || (q.county && county !== q.county)))
      continue;
    for (const [name, words, code] of areas) {
      if (
        q.city
          ? words.split(" ").includes(q.key)
          : code === q.zip &&
            (!q.key || q.key === name || q.key === city + name)
      )
        matches.push(city + name);
    }
  }
  return [...new Set(matches)];
}

// Use the same representative points as the Japanese place search.
// Build this small reverse index only on the first neighbourhood query.
function byTown() {
  const out = new Map<string, { point: Point; chome?: number }[]>();
  for (const point of neighbourhoods) {
    if (areaOf(point) < 0) continue;
    const bare = point.name
      .split("郡")
      .at(-1)!
      .replace(/大字|字/g, "");
    const suffix = /([一二三四五六七八九十]+)丁目$/.exec(bare);
    const key = suffix ? bare.slice(0, suffix.index) : bare;
    const rows = out.get(key) ?? [];
    const chome = suffix
      ? "〇一二三四五六七八九十".indexOf(suffix[1])
      : undefined;
    rows.push({ point, chome });
    out.set(key, rows);
  }
  return out;
}
let towns: ReturnType<typeof byTown> | undefined;
export function townPoints(keys: string[], chome?: number): Point[] {
  const index = (towns ??= byTown());
  return keys.flatMap((k) =>
    (index.get(k) ?? []).flatMap((t) =>
      !chome || chome === t.chome ? [t.point] : [],
    ),
  );
}
