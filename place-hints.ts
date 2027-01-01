import { venueGroups } from "./place-venues.ts";
import { distance, safe, type Point } from "./explore.ts";
import type { Coord } from "./foot.ts";
import { branchCaption, branchHit, branchQuery } from "./branch-search.ts";
export { branchCaption } from "./branch-search.ts";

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
  query = "",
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
  // An exact branch can be the only result. Show its verified caption
  // while keeping the original point, selection and bookmark identity.
  const requested = branchQuery(query);
  if (requested) points.forEach((p, i) => {
    if (!branchHit(requested, p, districts[i].split(" ")[0])) return;
    const label = branchCaption(p);
    if (label && !hints[i].startsWith(label))
      hints[i] = hints[i] ? label + "・" + hints[i] : label;
  });
  return hints;
}

export const placeHint = (text?: string) =>
  text
    ? '<small class="amenity-info place-hint">' + safe(text) + "</small>"
    : "";
