import { venueGroups } from "./place-venues.ts";
import { distance, safe, type Point } from "./explore.ts";
import type { Coord } from "./foot.ts";
import branches from "./place-branches.json" with { type: "json" };

// The source extract is keyed by a venue's *exact* name, role and position.
// A matching chain elsewhere must never inherit another store's floor.
const labels = new Map(
  branches.map(([name, kind, lon, lat, text]) => [
    [name, kind, lon, lat].join("\t"),
    String(text),
  ]),
);

// Only an exact source match can follow an endpoint into a trip.
// Relative positions belong to a single search result list.
export function branchCaption(p: Point) {
  return labels.get([p.name, p.kind, p.lon, p.lat].join("\t"));
}

const directions = [
  "北",
  "北北東",
  "北東",
  "東北東",
  "東",
  "東南東",
  "南東",
  "南南東",
  "南",
  "南南西",
  "南西",
  "西南西",
  "西",
  "西北西",
  "北西",
  "北北西",
];

function relative(from: Coord, point: Point, reference: string) {
  const metres = distance(from, point);
  if (!Number.isFinite(metres)) return "";
  if (metres < 5) return (reference || "基準点") + "から直線5m未満";
  // Initial bearing on the same sphere used for the search radius.
  const rad = Math.PI / 180;
  const a = from.lat * rad,
    b = point.lat * rad,
    dl = (point.lon - from.lon) * rad;
  const angle = Math.atan2(
    Math.sin(dl) * Math.cos(b),
    Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(dl),
  );
  const direction = directions[(Math.round((angle * 8) / Math.PI) + 16) % 16];
  const step = metres < 100 ? 5 : 10;
  const length =
    metres < 1000
      ? Math.round(metres / step) * step + "m"
      : (metres / 1000).toFixed(1) + "km";
  return (
    (reference ? reference + "から" : "") + direction + "・直線約" + length
  );
}

// Two faraway branches can be in the same compass sector at the same
// rounded distance. Break that tie by their actual relative positions.
function distinguish(points: Point[], ids: number[], hints: string[]) {
  const xs = ids.map((i) => points[i].lon),
    ys = ids.map((i) => points[i].lat);
  const horizontal =
    (Math.max(...xs) - Math.min(...xs)) * Math.cos((ys[0] * Math.PI) / 180) >
    Math.max(...ys) - Math.min(...ys);
  const axis = (p: Point) => (horizontal ? p.lon : -p.lat);
  const values = [...new Set(ids.map((i) => axis(points[i])))].sort(
    (a, b) => a - b,
  );
  if (values.length < 2) return;
  const start = horizontal ? "西" : "北",
    end = horizontal ? "東" : "南";
  for (const i of ids) {
    const rank = values.indexOf(axis(points[i]));
    hints[i] +=
      values.length === 2
        ? "（" + (rank ? end : start) + "側）"
        : "（" + start + "から" + (rank + 1) + "番目）";
  }
}

// Parallel strings are for the current result list only. They are never
// added to Point, saved places, directions, or the ranking criteria.
export function placeHints(
  points: Point[],
  districts: string[],
  from: Coord,
  reference: string,
) {
  const hints = points.map(() => "");
  for (const ids of venueGroups(points, districts)) {
    const title = ids.map((i) => branchCaption(points[i]));
    const ties = new Map<string, number[]>();
    ids.forEach((i, k) => {
      const label = title[k];
      // A lone floor says nothing about the floor of an unlabelled peer.
      if (
        label &&
        !/^\d+階$/.test(label) &&
        title.indexOf(label) === title.lastIndexOf(label)
      ) {
        hints[i] = label;
        return;
      }
      const position = relative(from, points[i], reference);
      if (!position) return;
      hints[i] = label ? label + "・" + position : position;
      const same = ties.get(hints[i]) ?? [];
      same.push(i);
      ties.set(hints[i], same);
    });
    for (const same of ties.values())
      if (same.length > 1) distinguish(points, same, hints);
  }
  return hints;
}

export const placeHint = (text?: string) =>
  text
    ? '<small class="amenity-info place-hint">' + safe(text) + "</small>"
    : "";
