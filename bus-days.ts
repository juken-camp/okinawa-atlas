import releases from "./bus-editions.json" with { type: "json" };
import { todayJST } from "./calendar.ts";
import { areaOf } from "./map-state.ts";
import type { Line, Stop } from "./transit.ts";

// The two planners and school comparisons read the same records. The OSM
// data has no service dates or permission checks and stays separate.
type Provider = {
  id: string; brand: string; name: string; url: string; end: string; caution?: string;
};
type Bulletin = { start: string; end: string; note: string; url?: string; exclude?: boolean };
type Notice = Bulletin & { id: string; brand: string; url: string };
export type BusService = Provider & {
  day: string; key: string; pattern: number; heading: string;
};
export type BusCheck = {
  day: string; state: "current" | "none" | "expired" | "unavailable" | "invalid";
  end: string; mapMissing?: boolean; yearEnd: boolean; notices: Notice[]; limitedTo?: string[];
};
type Source = {
  format: number; key: string; area: number; edition: string;
  providers: (Provider & { notices?: Bulletin[] })[];
  paths: number[][];
  days: string[];
  lines: [number, string, string, number, number, Stop[]][];
};
export const busEdition = releases.edition;
export const hasBusData = (area: number | undefined) =>
  area !== undefined && !!releases.files[area];

const validDate = (s: string) =>
  /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().startsWith(s);

function unpack(src: Source, area: number) {
  const file = releases.files[area];
  if (src.format !== 1 || src.key !== file.key || src.edition !== busEdition || src.area !== area)
    throw Error("Wrong bus data revision");
  const paths = src.paths.map(deltas => {
    if (deltas.length < 4 || deltas.length % 2) throw Error("Incomplete shape");
    const path: Line["path"] = [];
    let x = 0, y = 0;
    for (let i = 0; i < deltas.length; i += 2) {
      x += deltas[i]; y += deltas[i + 1];
      const lon = x / 1e6, lat = y / 1e6;
      if (areaOf({ lon, lat }) !== area) throw Error("Unexpected service area");
      path.push([lon, lat]);
    }
    return path;
  });
  const bulletins: Notice[] = [];
  const providers = src.providers.map(({ notices, ...provider }) => {
    const { id, brand } = provider;
    for (const item of notices ?? []) {
      const url = item.url ?? provider.url;
      if (!validDate(item.start) || !validDate(item.end) || item.start < busEdition ||
          item.start > item.end || item.end > provider.end || !item.note || !url.startsWith("https://"))
        throw Error("Invalid operator bulletin");
      bulletins.push({ ...item, id, brand, url });
    }
    return provider;
  });
  const records = src.lines.map(([operator, route, title, p, d, stops]) => {
    const provider = providers[operator], path = paths[p], days = src.days[d];
    if (!provider || !validDate(provider.end) || provider.end > file.end ||
        !provider.url.startsWith("https://") || !provider.brand || !route || !title ||
        !path || !days || !/^[01]+$/.test(days) || stops.length < 2 ||
        days.length !== 1 + (Date.parse(provider.end) - Date.parse(busEdition)) / 86400000)
      throw Error("Incomplete bus record");
    for (const [i, [name, j, lon, lat, mask]] of stops.entries()) {
      if (!name || !Number.isInteger(j) || !path[j] || areaOf({ lon, lat }) !== area ||
          (i > 0 && stops[i - 1][1] >= j) || (mask !== undefined && mask !== 1 && mask !== 2))
        throw Error("Invalid bus stop order or permissions");
    }
    return { line: provider.brand + " " + title, path, stops, days, provider,
      key: provider.id + "/" + route };
  });
  return { records, providers, bulletins };
}

// Cache only the public records. Recheck the local Japanese date, publication
// period and calendar mask on every query, including offline/PWA restores.
export function busCalendar(read: (name: string) => Promise<unknown>) {
  const cache = new Map<number, Promise<ReturnType<typeof unpack>>>();
  return async (area: number, day: string, today = todayJST()) => {
    const file = releases.files[area];
    const yearEnd = /-(12-(29|30|31)|01-0[123])$/.test(day);
    const result = (state: BusCheck["state"], lines: Line[] = [], notices: Notice[] = [], limitedTo?: string[]) =>
      ({ check: { day, state, end: file?.end ?? "", yearEnd, notices, limitedTo }, lines });
    if (!file || !validDate(day) || day < today || day < busEdition || today < busEdition)
      return result("invalid");
    if (day > file.end) return result("expired");
    try {
      let pending = cache.get(area);
      if (!pending) {
        pending = read(`bus-days/${area}-${file.key}`).then(data => unpack(data as Source, area));
        cache.set(area, pending);
      }
      const { records, providers, bulletins } = await pending;
      const active = providers.filter(p => day <= p.end);
      const limited = active.length === providers.length ? undefined : active.map(p => p.brand);
      const notices = bulletins.filter(n => n.start <= day && day <= n.end);
      const excluded = new Set(notices.filter(n => n.exclude).map(n => n.id));
      const offset = (Date.parse(day) - Date.parse(busEdition)) / 86400000;
      const lines: Line[] = [];
      for (const [pattern, { line, path, stops, days, provider, key }] of records.entries()) {
        if (day > provider.end || days[offset] !== "1" || excluded.has(provider.id)) continue;
        const heading = stops[stops.length - 1][0];
        lines.push({ line, path, stops, service: { ...provider, key, day, heading, pattern } });
      }
      return result(lines.length ? "current" : "none", lines, notices, limited);
    } catch {
      cache.delete(area);
      return result("unavailable");
    }
  };
}
