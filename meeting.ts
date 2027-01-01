import names from "./meeting-places.json" with { type: "json" };
import { normal } from "./catalog.ts";
import { supportsTransit } from "./compare-travel.ts";
import {
  airportForCode,
  landmarkAliases,
  landmarkPoints,
  placeDistrict,
  sourceLandmark,
  stationCategory,
  stationQuery,
  type Point,
} from "./explore.ts";
import { areaOf } from "./map-state.ts";
import { eligible } from "./nearby.ts";
import { regions } from "./regions.ts";
import type { Planner } from "./route-view.ts";

// This is an explicit, append-only list of public meeting places, not a
// lookup over arbitrary points. Never reuse an ID, including after a closure.
// Reject missing, renamed or ambiguous records instead of guessing by name,
// proximity or the array order of landmarks.json.
const kinds: Record<string, string> = {
  a: "空港", f: "港", b: "バス停", r: "駅",
  s: "商店", v: "観光", p: "公園", c: "公共施設",
};
export const meetingGroups = [
  ["af", "空港・港"], ["rb", "駅・バス"],
  ["s", "買い物"], ["v", "観光・文化"], ["p", "公園・景勝地"], ["c", "市役所・役場"],
] as const;
const byId = new Map<string, Point>();
const byPoint = new Map<Point, string>();
for (const [id, name] of Object.entries(names)) {
  const hits = landmarkPoints.filter(p => p.name === name && p.kind === kinds[id[0]]);
  if (hits.length !== 1 || areaOf(hits[0]) < 0 || byPoint.has(hits[0])) continue;
  byId.set(id, hits[0]);
  byPoint.set(hits[0], id);
}

export const meetingPlace = (id: string) => byId.get(id);
export const meetingArea = (p: Point) => placeDistrict(p) || regions[areaOf(p)];
export function findMeetings(query: string, area = "", group = "") {
  const words = query.split(/\s+/).map(normal).filter(Boolean);
  const station = stationQuery(query), stationsOnly = stationCategory(query);
  const airport = airportForCode(query);
  const rows = [...byId].filter(([id, p]) => {
    if (group && !group.includes(id[0])) return false;
    if (area && String(areaOf(p)) !== area) return false;
    if (airport) return p.kind === "空港" && p.name === airport;
    if (stationsOnly) return p.kind === "駅";
    if (p === station?.venue || (p.kind === "駅" && p.name === station?.name)) return true;
    const label = normal([p.name, p.kind, regions[areaOf(p)], meetingArea(p), landmarkAliases(p)].join(" "));
    return words.every(w => label.includes(w));
  });
  // The park before its station, the station before a district match.
  const key = normal(query);
  if (key) {
    const rank = (p: Point) => p === station?.venue || normal(p.name) === key ? 2 : Number(normal(p.name).includes(key));
    rows.sort(([, a], [, b]) => rank(b) - rank(a));
  }
  return rows;
}

export const meetingModes = { walk: "徒歩", car: "車", rail: "ゆいレール", bus: "バス" } as const;
type Mode = keyof typeof meetingModes;
export type Meeting = { to: Point; route?: { from: Point; mode: Mode } };

function approved(p?: Point) {
  const original = p && sourceLandmark(p);
  return original && byPoint.has(original) ? original : undefined;
}

function canSearch(from: Point, to: Point, mode: Mode) {
  if (!eligible(from, to)) return false;
  return mode === "rail" || mode === "bus" ? supportsTransit(mode, areaOf(from)) : true;
}

// A parking transfer, different islands or a mode without regional data
// cannot be reproduced. In that case only offer the public destination.
export function meetingOffer(
  plan: Pick<Planner, "origin" | "destination" | "mode" | "motor" | "via" | "stop" | "busDay">,
): Meeting | undefined {
  const to = approved(plan.destination);
  if (!to) return;
  const from = approved(plan.origin);
  const mode = plan.motor ? "car" : plan.mode;
  if (!from || plan.via || plan.stop || (mode === "bus" && plan.busDay) || !canSearch(from, to, mode)) return { to };
  return { to, route: { from, mode } };
}

// Opt in separately to the departure. The fragment is never written into
// the sender's location or history. The URL inherits only the app root.
export function meetingUrl(meeting: Meeting, base: string, includeRoute = false) {
  const { to, route } = meeting;
  const destination = byPoint.get(to);
  if (!destination) return;
  let path = destination;
  if (includeRoute) {
    if (!route || typeof route.mode !== "string" || !Object.hasOwn(meetingModes, route.mode)) return;
    const origin = byPoint.get(route.from);
    if (!origin || !canSearch(route.from, to, route.mode)) return;
    path = [route.mode, origin, destination].join("/");
  }
  const link = new URL("./", base);
  if (link.protocol !== "https:" && link.protocol !== "http:") return;
  link.username = link.password = "";
  link.hash = "route/m1/" + path;
  return link.href;
}

export function readMeeting(fragment: string): Meeting | undefined {
  const match = /^#route\/m1\/(?:(walk|car|rail|bus)\/([a-z]\d{2})\/)?([a-z]\d{2})$/.exec(fragment);
  if (!match) return;
  const [, transport, origin, destination] = match;
  const to = byId.get(destination);
  if (!to) return;
  if (!origin) return { to };
  const from = byId.get(origin);
  const mode = transport as Mode;
  if (from && canSearch(from, to, mode)) return { to, route: { from, mode } };
}
