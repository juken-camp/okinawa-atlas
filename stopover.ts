import { accessCheck, sameAccess } from "./route-access.ts";
import type { Route } from "./foot.ts";
import { areaOf } from "./map-state.ts";
import { routeLocation } from "./explore.ts";
import { parkingLeg } from "./parking-legs.ts";
import { legPins, tripPoint, type StopPlan } from "./trip-pins.ts";
import type { Planner } from "./route-view.ts";
import { routeProblem } from "./outing.ts";
import { walkingTime } from "./commute.ts";
import { request } from "./session.ts";

type Segment = { route?: Route; error: string };
export type StopRoutes = readonly [Segment, Segment];

export function canStop(p: StopPlan) {
  return !!(p.origin && p.destination && p.mode === "walk" && !p.via);
}

// Resolve station doors and separate vehicle exits for each directed
// pair, not for the itinerary as a whole. A → S → A is valid.
export function outingLeg(p: StopPlan, index: 0 | 1 = p.stopIndex ?? 0) {
  if (!p.stop) return parkingLeg(p);
  if (!canStop(p)) return;
  const [a, b] = legPins({ ...p, stopIndex: index });
  return parkingLeg({
    origin: tripPoint(p, a), destination: tripPoint(p, b),
    mode: p.mode, motor: p.motor,
  });
}

// Two independent requests on the existing local graph worker. Do not
// draw a line between unmatched roads or assume access through a complex.
export async function stopRoutes(p: Planner, query = request): Promise<StopRoutes> {
  const mode = p.motor ? "car" : "walk";
  const leg = async (i: 0 | 1): Promise<Segment> => {
    const points = outingLeg(p, i);
    if (!points || !p.stop) return { error: "立ち寄り先を選んでください。" };
    const { from, to } = points;
    const [a, b] = legPins({ ...p, stopIndex: i });
    const issue = routeProblem(tripPoint(p, a)!, tripPoint(p, b)!) || routeProblem(from, to);
    if (issue) {
      const names = i ? "立ち寄り先と目的地" : "出発地と立ち寄り先";
      const error = areaOf(from) < 0 || areaOf(to) < 0 || areaOf(from) !== areaOf(to)
        ? names + "を同じ島で選んでください。船や飛行機の経路は対象外です。"
        : names + "が近すぎます。位置を調整してください。";
      return { error };
    }
    const result = await query({
      from: routeLocation(from), to: routeLocation(to), mode,
      area: areaOf(from), noSteps: p.noSteps, pace: p.pace,
    }).catch(() => ({ ticket: 0, error: true, route: undefined }));
    if (result.error)
      return { error: "経路データを取得できませんでした。通信環境をご確認ください。" };
    return { route: result.route ?? undefined, error: "" };
  };
  return Promise.all([leg(0), leg(1)]);
}

export function selectStopLeg(p: Planner, index: 0 | 1) {
  if (!p.stop || !p.stopRoutes || p.busy) return false;
  const { route, error } = p.stopRoutes[index];
  p.stopIndex = index;
  p.walk = p.motor ? undefined : route;
  p.car = p.motor ? route : undefined;
  p.error = error;
  return true;
}

export function measured({ route, error }: Segment) {
  return !error && route && Number.isFinite(route.length) && route.length >= 1 &&
    route.path.length >= 2 ? route : undefined;
}

export function stopTotal(p: Planner) {
  if (!p.stop || !p.stopRoutes) return;
  const [a, b] = p.stopRoutes.map(measured);
  if (!a || !b) return;
  const length = a.length + b.length;
  const minutes = p.motor
    ? Math.ceil(length * 60 / ((p.kph ?? 30) * 1000))
    : walkingTime(length, p.pace);
  return {
    length, minutes,
    important: accessCheck(a).important || accessCheck(b).important,
    gaps: [...a.gaps, ...b.gaps],
  };
}

export function segmentStatus(leg: Segment) {
  if (leg.error) return "要確認";
  if (leg.route && sameAccess(leg.route)) return "位置を確認";
  return measured(leg) ? "" : "経路なし";
}
