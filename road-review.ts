import type { Coord, Route } from "./foot.ts";
import { profile, meters } from "./commute.ts";
import type { RoadNote } from "./walk-info.ts";

// Colour carries no claim about safety. A missing tag stays unknown.
// Names, lighting and footway evidence are independent observations.
export const streetKinds = [
  { label: "歩道の有無は不明", color: "#7c8e9b" },
  { label: "歩行者用の道", color: "#006e91" },
  { label: "階段", color: "#7049a6" },
  { label: "横断部分", color: "#946333" },
  { label: "歩道の記録あり", color: "#00856d" },
  { label: "歩道なしの記録", color: "#b44032" },
  { label: "歩道は別の線で記録", color: "#4663af" },
] as const;
export type RoadSpan = {
  first: number;
  last: number;
  start: number;
  end: number;
  label: string;
  color: string;
};
export type ReviewTab = "paths" | "names" | "checks";
export type RoadReview = {
  leg: Route;
  length: number;
  totals: number[];
  lit: number;
  unlit: number;
  unlitUnknown: number;
  groups: Record<ReviewTab, RoadSpan[]>;
};
export type RoadChoice = {
  review: RoadReview;
  title: string;
  tab: ReviewTab;
  at: number;
};
export function inspectRoad(leg: Route, notes: RoadNote[]): RoadReview {
  if (notes.length !== leg.path.length - 1) throw Error("区間数が一致しません");
  const { distances } = profile(leg),
    totals = streetKinds.map(() => 0);
  const paths: RoadSpan[] = [],
    names: RoadSpan[] = [],
    noWalk: RoadSpan[] = [],
    dark: RoadSpan[] = [],
    dirt: RoadSpan[] = [],
    steps: RoadSpan[] = [];
  let lit = 0,
    unlit = 0;
  for (const [i, { name, flags }] of notes.entries()) {
    const start = distances[i],
      end = distances[i + 1],
      length = end - start;
    if (length <= 0) continue;
    const kind = flags & 7;
    const row = streetKinds[kind];
    if (!row) throw Error("歩道の種別を判定できません");
    totals[kind] += length;
    function record(target: RoadSpan[], label: string, color: string) {
      const tail = target.at(-1);
      if (tail && tail.label === label && tail.end === start) {
        tail.last = i + 1;
        tail.end = end;
      } else target.push({ label, color, first: i, last: i + 1, start, end });
    }
    record(paths, row.label, row.color);
    if (name) record(names, name, "#005b80");
    if (kind === 5) record(noWalk, row.label, row.color);
    if (kind === 2) record(steps, row.label, row.color);
    if (flags & 8) record(dirt, "未舗装・砂利道などの記録", "#935514");
    if (flags & 16) lit += length;
    if (flags & 32) {
      unlit += length;
      record(dark, "照明なしの記録", "#694781");
    }
  }
  const checks = [...noWalk, ...dark, ...dirt, ...steps].sort(
    (a, b) => a.start - b.start || a.end - b.end,
  );
  return {
    leg,
    length: leg.length,
    totals,
    lit,
    unlit,
    unlitUnknown: Math.max(0, leg.length - lit - unlit),
    groups: { paths, names, checks },
  };
}
export function roadSlice(choice: RoadChoice) {
  const { review, tab, at } = choice,
    span = review.groups[tab][at];
  if (!span) return;
  return {
    path: review.leg.path.slice(span.first, span.last + 1),
    color: span.color,
    label: span.label,
  };
}
export function sectionLength(m: number) {
  return m > 0 && m < 1 ? "1m未満" : meters(m);
}
export function roadBounds(span: RoadSpan) {
  // Kilometres rounded to 2 decimals can hide a short bridge or flight of steps.
  const at = (m: number) => Math.round(m).toLocaleString("ja-JP");
  return at(span.start) + " 〜 " + at(span.end) + " m";
}
export type RoadSlice = { path: Coord[]; color: string; label: string };
