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

const zipTail = /(?:,\s*|\s+)〒?\s*(90[0-7])-?(\d{4})$/;
export function parseLabel(text: string): Query | undefined {
  const code = /^(?:〒\s*|JP-?)?(90[0-7])-?(\d{4})$/i.exec(text);
  if (code) return { key: "", tail: [], zip: code[1] + code[2] };
  if (!text.includes(",") || !/[a-z]/i.test(text)) return;
  const norm = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\u0304/g, "")
    .replace(/\s+/g, " ")
    .replace(/,\s*japan$/, "");
  const zip = zipTail.exec(norm);
  const fields = norm
    .replace(zipTail, "")
    .split(",")
    .map((s) => s.trim());
  const prefecture = /^okinawa(?:[ -](?:ken|prefecture|pref\.?))?$/.test(
    fields.at(-1)!,
  );
  if (prefecture) fields.pop();
  const district = /^([a-z]+)[ -](?:gun|district|county)$/.exec(
    fields.at(-1) ?? "",
  );
  if (district) fields.pop();
  const town = fields.pop();
  if (!town) return;
  const city = town === "okinawa" && prefecture ? "沖縄市" : cityOf(town);
  if (!city || !fields.length || fields.length > 2) return;
  const first = fields.join(" ").replace(/ *- */g, "-");
  // Preserve an explicit chome. "9-1 Mihama" is a parcel whereas
  // "1 Chome-1-1 Mihama" is in the separate numbered neighbourhood.
  const line =
    /^(?:(\d{1,2})[ -]?chou?me[ -])?(\d{1,6}(?:-\d{1,6}){0,3}) ([a-z][a-z '-]*)$/.exec(
      first,
    );
  const neighbourhood = /^[a-z][a-z '-]*$/.test(first);
  if (!line && !neighbourhood) return;
  const tail = line ? line[2].split("-").map(Number) : [];
  if (tail.includes(0) || (line?.[1] && (!+line[1] || tail.length > 3))) return;
  return {
    city,
    county: district?.[1],
    zip: zip ? zip[1] + zip[2] : undefined,
    key: (line ? line[3] : first).replace(/^aza[ -]/, "").replace(/[ '-]/g, ""),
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
