import { nahaCarHint } from "../airport-car.ts";
import { meters } from "../commute.ts";
import { accessCheck } from "../route-access.ts";
import {
  landmarkPoints, routeLocation, sourceLandmark, walkingPoint, type Point,
} from "../explore.ts";
import type { Route } from "../foot.ts";
import { parkingLeg } from "../parking-legs.ts";
import { parentPlace, walkLimit } from "../passenger-access.ts";
import type { Mode, Ride } from "./state.ts";

type Existing = { from?: Point; to?: Point; walk?: Route; car?: Route };

export function ridePoints(
  mode: Mode,
  [origin, destination]: readonly [Point | undefined, Point | undefined],
  input: Existing,
) {
  // A pin can share a facility's coordinates without its access rules.
  // Keep a supplied route and its exact endpoints only for the original pair.
  const route =
    origin && destination && origin === input.from && destination === input.to
      ? input[mode]
      : undefined;
  // Resolve the same single leg as the daily planner. Keep the user's
  // selection intact for mode changes, swapping and the separate bus lookup.
  const leg = route
    ? undefined
    : parkingLeg({
        origin,
        destination,
        ...(mode === "car" ? { motor: true } : { mode }),
      });
  return { from: leg?.from ?? origin, to: leg?.to ?? destination, route };
}

// A passenger may explicitly select a gate or a pin at the station. Keep
// it fixed, including when the supplied route already ends at that gate.
export function stationGoal(mode: Mode, selected: Point | undefined, end: Point) {
  if (!selected || sourceLandmark(selected)?.kind !== "駅") return false;
  const gate = walkingPoint(selected);
  return gate !== selected && end === (mode === "car" ? selected : gate);
}

// Always derive both modes from the original trip. The embedded page has
// its own copy of the station records. A stale or ambiguous pair stays fixed.
export function switchGoal(ride: Ride, byCar: boolean) {
  const { area, noSteps } = ride;
  let { to, name } = ride;
  if (ride.stationGoal && !to.campus && !to.facility) {
    const matches = landmarkPoints.filter((station) => {
      if (station.kind !== "駅") return false;
      const gate = walkingPoint(station);
      const start = ride.mode === "car" ? station : gate;
      return gate !== station && start.name === name &&
        start.lon === to.lon && start.lat === to.lat;
    });
    if (matches.length === 1) {
      const point = byCar ? matches[0] : walkingPoint(matches[0]);
      name = point.name;
      to = routeLocation(point);
    }
  }
  return { name, request: { area, noSteps, to: { ...to, campus: !!to.campus } } };
}

export function rideRepresentative(point?: Point) {
  if (!point) return false;
  const source = sourceLandmark(point);
  return (
    point.byAddress === true || source?.kind === "駅" || source?.kind === "空港"
  );
}

// The loading card clamps names on small screens. Keep both offsets on
// their own line, separate from names and the distance travelled on roads.
export function rideGapLine(route: Pick<Route, "gaps" | "length">) {
  if (!accessCheck(route).visible) return "";
  const parts = route.gaps.map((m, i) => {
    if (m < 0.05) return "";
    const distance = m < 1 ? "1 m未満" : "約" + meters(m);
    return (i ? "目的地 " : "出発地 ") + distance;
  });
  return "未計算（直線）　" + parts.filter(Boolean).join("・");
}

export function rideEntryHint(mode: Mode, from: Point, to: Point) {
  const gates = [from, to].filter((p) => parentPlace(p) && p.kind !== "港");
  if (mode === "car")
    return nahaCarHint([from, to]) ||
      (gates.length ? "歩行者用の目印です。車の乗降場所は現地でご確認ください。" : "");
  if (!gates.length) return "";
  const bridge = gates.find((p) => p.kind === "通路");
  return bridge ? walkLimit(bridge) : "駅や施設の中の移動は含みません。";
}
