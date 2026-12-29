// OSM 2026-12-17, © OpenStreetMap contributors, ODbL 1.0.
// These are reviewed public points, never guesses from nearby POI names.
// See docs/passenger-access.md and scripts/check-passenger-access.py.
import entries from "./passenger-points.json" with { type: "json" };
import type { Point } from "./explore.ts";

const roles = new Map<Point, string>();
const walking = new Map<string, Point>();
export const passengerPoints = entries.map(row => {
  const p: Point = {
    name: row.at + " " + row.label,
    lon: row.lon, lat: row.lat, kind: row.kind ?? "出入口",
    amenity: row.hint ?? "徒歩の出入口です。駅構内の移動は計算に含みません。",
  };
  roles.set(p, row.at);
  if (row.walk) walking.set(row.at, p);
  return { p, alias: row.alias ?? "" };
});

export const parentPlace = (p: Point) => roles.get(p);
export const stationAccess = (name: string) => walking.get(name);
export const hasChoices = (name: string) => entries.some(row => row.at === name && !row.walk && row.kind !== "港");
export const walkLimit = (gate: Point) => gate.kind === "通路"
  ? "駅の出入口と歩道橋の間は計算に含みません。"
  : "駅構内の移動は含みません。";

// Airport/port category buttons are for passenger trips. The other airfields
// and harbours remain searchable by their specific names.
const terminals = new Set(["那覇空港", "新石垣空港", "久米島空港", "宮古空港"]);
const ports = new Set(["那覇港フェリーターミナル", "石垣港離島ターミナル", "本部港", "兼城港", "渡久地港"]);
export function passengerRank(p: Point) {
  if (p.kind === "空港") return terminals.has(p.name) ? 0 :
    p.name === "下地島空港" ? 1 : p.name.endsWith("空港") ? 2 : undefined;
  if (p.kind === "港") return ports.has(p.name) || roles.has(p) ? 0 : 1;
}

export function passengerHint(p: Point) {
  if (p.kind === "駅") {
    const access = stationAccess(p.name);
    if (access) return "徒歩の発着点は「" + access.name + "」です。" + (access.kind === "通路" ? walkLimit(access) : "");
  }
  if (p.kind === "空港") {
    if (p.name === "那覇空港") return "国内線の代表点です。ゆいレールへの連絡通路は2階3番出入口側です。";
    if (p.name === "下地島空港") return "飛行場の代表点です。旅客棟付近の目印に「みやこ下地島空港」のバス停も選べます。";
    if (terminals.has(p.name)) return "旅客ターミナルの代表点です。";
    return "飛行場の代表点です。旅客棟の位置や一般利用の可否は別途ご確認ください。";
  }
  if (p.kind === "港" && p.name === "那覇港フェリーターミナル")
    return "通堂町の旅客ターミナルです。泊港・那覇新港とは場所が異なります。";
}
