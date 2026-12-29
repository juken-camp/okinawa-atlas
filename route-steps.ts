import { districtName } from "./district-name.ts";
import type { Coord, Route } from "./foot.ts";
import { separation } from "./commute.ts";
import { maneuvers } from "./drive/guidance.ts";
import {
  streets,
  towns,
  type Street,
  type Town,
} from "./drive/street-guide.ts";
import { packed } from "./locality.ts";
import type { RoadSlice } from "./road-review.ts";

export type Step = {
  first: number;
  last: number;
  start: number;
  end: number;
  change: "start" | "left" | "right" | "back";
  bearing: number;
  area: string;
  road: string;
};

export type StepChoice = {
  tab: "steps";
  at: number;
  motor: boolean;
  from: string;
  to: string;
  review: { leg: Route; steps: Step[] };
};

function distances(r: Route) {
  const s = [0];
  for (let i = 1; i < r.path.length; i++)
    s.push(s[i - 1] + separation(r.path[i - 1], r.path[i]));
  const total = s.at(-1)!;
  if (!total) return [];
  // Keep endpoints and cumulative length identical to the graph result.
  for (let i = 1; i < s.length; i++) s[i] = (s[i] / total) * r.length;
  return s;
}
function nextPoint(s: number[], at: number) {
  let lo = 0,
    hi = s.length - 1;
  while (lo + 1 < hi) {
    const middle = (lo + hi) >>> 1;
    if (s[middle] < at) lo = middle;
    else hi = middle;
  }
  return hi;
}

function pointAt(path: Coord[], s: number[], at: number) {
  const i = nextPoint(s, at),
    a = path[i - 1],
    b = path[i];
  const t = (at - s[i - 1]) / (s[i] - s[i - 1] || 1);
  return { lon: a.lon + (b.lon - a.lon) * t, lat: a.lat + (b.lat - a.lat) * t };
}
function bearing(a: Coord, b: Coord) {
  const x =
    (b.lon - a.lon) * 111320 * Math.cos(((a.lat + b.lat) * Math.PI) / 360);
  return Math.atan2(x, (b.lat - a.lat) * 110800);
}

// Reuse the trip's shape-based cues without loading Three or simulating a
// drive. Snap a cue to a vertex. The coloured spans must share endpoints
// and the union must equal the original route, even at duplicate vertices.
export function routeSteps(leg: Route): Step[] {
  const { path, length } = leg;
  if (length < 1 || path.length < 2) return [];
  const s = distances(leg);
  if (!s.length) return [];
  const base = path[0],
    east = 111320 * Math.cos((base.lat * Math.PI) / 180);
  const turns = maneuvers((t) => {
    const p = pointAt(path, s, t * length);
    return { x: (p.lon - base.lon) * east, z: (base.lat - p.lat) * 110800 };
  }, length);
  const steps: Step[] = [];
  let first = 0;
  let change: Step["change"] = "start";
  const add = (last: number) => {
    const start = s[first],
      end = s[last];
    const b = pointAt(path, s, Math.min(start + 20, end));
    const angle = (Math.round((bearing(path[first], b) * 4) / Math.PI) + 8) % 8;
    steps.push({
      first,
      last,
      start,
      end,
      change,
      bearing: angle,
      area: "",
      road: "",
    });
    first = last;
  };
  for (const cue of turns) {
    const j = nextPoint(s, cue.distance);
    const i = s[j] - cue.distance < cue.distance - s[j - 1] ? j : j - 1;
    if (s[i] - s[first] < 4 || length - s[i] < 4) continue;
    add(i);
    change = cue.icon === "↱" ? "right" : cue.icon === "↰" ? "left" : "back";
  }
  add(path.length - 1);
  return steps;
}

const heading = ["北", "北東", "東", "南東", "南", "南西", "西", "北西"];
export function stepLabel(s: Step) {
  const dir = heading[s.bearing];
  if (s.change === "start") return dir + "へ出発";
  if (s.change === "back") return "折り返して" + dir + "へ";
  return (s.change === "left" ? "左" : "右") + "に曲がって" + dir + "へ";
}
export function stepSlice(c: StepChoice): RoadSlice | undefined {
  const step = c.review.steps[c.at];
  if (!step) return;
  return {
    path: c.review.leg.path.slice(step.first, step.last + 1),
    color: "#006ab9",
    label: stepLabel(step),
  };
}

type Sources = {
  street?: ReturnType<typeof streets>;
  area?: ReturnType<typeof towns>;
};

// Mark the locality entered at the beginning of the span. A road name is
// only shown if the centreline, heading and multiple interior points agree.
export function describeSteps(c: StepChoice, sources: Sources) {
  const { steps, leg } = c.review;
  const s = distances(leg);
  for (const row of steps) {
    const point = (m: number) => pointAt(leg.path, s, m);
    const len = row.end - row.start;
    const here = sources.area?.(point(row.start + Math.min(12, len * 0.5)));
    if (here) row.area = here.city + " " + districtName(here);
    const names: string[] = [];
    if (sources.street)
      for (const f of [0.18, 0.5, 0.82]) {
        const d = row.start + len * f,
          eps = Math.min(3, len * 0.1);
        const t = bearing(point(d - eps), point(d + eps));
        const name = sources.street(
          point(d),
          Math.sin(t),
          Math.cos(t),
          !c.motor,
        );
        if (name) names.push(name);
      }
    const match = names.find((n, i) => names.indexOf(n) < i);
    if (match) row.road = match;
  }
}

// Static, same-origin dictionaries only. Search terms, coordinates and
// the path stay on this device. The list itself works without either file.
let lookup: Promise<Sources> | undefined;
export async function nameSteps(c: StepChoice) {
  const result = await (lookup ??= Promise.all([
    packed<Street[]>("guide-roads")
      .then(streets)
      .catch(() => undefined),
    packed<Town[]>("guide-towns")
      .then(towns)
      .catch(() => undefined),
  ]).then(([street, area]) => ({ street, area })));
  if (!result.street || !result.area) lookup = undefined;
  describeSteps(c, result);
}
