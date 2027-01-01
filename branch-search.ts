import branches from "./place-branches.json" with { type: "json" };
import type { Point } from "./explore.ts";

// Same extract as the visible labels. Coordinates identify catalogue rows,
// never destinations that can be returned if a catalogue is unavailable.
type Site = Pick<Point, "name" | "kind" | "lon" | "lat">;
const id = (p: Site) => [p.name, p.kind, p.lon, p.lat].join("\t");
const labels = new Map(
  branches.map(([name, kind, lon, lat, text]) => [
    [name, kind, lon, lat].join("\t"),
    String(text),
  ]),
);
export const branchCaption = (p: Site) => labels.get(id(p));

const compact = (s: string) =>
  s.normalize("NFKC").toLowerCase()
    .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96))
    .replace(/[\s・]/g, "")
    .replace(/せぶん[-‐‑−]いれぶん/g, "せぶんいれぶん")
    .replace(/[一二三四五六七八九](?=丁目)/g, n => String("〇一二三四五六七八九".indexOf(n)))
    .replace(/(\d)階(?=店|$)/g, "$1f");

type Branch = { brand: string; key: string };
const full = new Map<string, Branch[]>(), short = new Map<string, Branch[]>();
function index() {
  for (const [key, label] of labels) {
    // A floor alone does not identify a branch. Where a verified floor
    // was appended to the name, recognise both exact display forms.
    if (/^\d+階$/.test(label)) continue;
    const brand = key.split("\t", 1)[0];
    for (const text of new Set([label, label.replace(/・\d+階$/, "")])) {
      const add = (map: Map<string, Branch[]>, value: string) => {
        const name = compact(value);
        map.set(name, [...(map.get(name) ?? []), { brand, key }]);
      };
      add(full, brand + text);
      add(short, text);
    }
  }
}

export function branchQuery(query: string) {
  if (query.length < 3 || query.length > 200) return;
  if (!full.size) index();
  const q = compact(query);
  const lookup = (text: string, city = "") => {
    const exact = full.get(text);
    const records = exact ?? short.get(text);
    if (records) return { records, city, complete: !!exact };
  };
  const plain = lookup(q);
  if (plain) return plain;
  const scoped = /^(?:沖縄県)?(.+?[市町村])(.+)$/.exec(q);
  if (scoped) return lookup(scoped[2], scoped[1]);
}
export type BranchQuery = NonNullable<ReturnType<typeof branchQuery>>;

export function branchHit(q: BranchQuery, p: Site, city: string) {
  if (q.city && q.city !== city) return false;
  for (const r of q.records)
    if (p.name === r.brand && id(p) === r.key) return true;
  return false;
}
