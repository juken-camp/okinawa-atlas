import type { Coord, Route } from "../foot.ts";
import type { Trip } from "../transit.ts";
export type Mode = "car" | "walk" | "bus";

// No tokens, address strings, saved homes, notes or school records cross
// the player boundary. The embedded page only receives the selected trip.
export type Ride = {
  name: string;
  area: number;
  route: Route;
  to: Coord;
  mode: Mode;
  bus?: Trip;
  pilot?: boolean;
  noSteps?: boolean;
  walkPace?: number;
};
export type Signal =
  "ready" | "error" | "ended" | "terrain" | "rendering" | "painted";
export type Request = {
  area: number;
  from: Coord;
  to: Coord;
  car: boolean;
  noSteps?: boolean;
};
export function validateRide(data: Ride) {
  if (
    !data ||
    !Number.isInteger(data.area) ||
    data.area < 0 ||
    data.area > 3 ||
    !["car", "bus", "walk"].includes(data.mode)
  )
    return false;
  if (
    data.mode === "bus" &&
    (!data.bus || data.bus.kind !== "bus" || data.bus.legs?.length !== 3)
  )
    return false;
  const validCoord = (p: Coord) =>
    !!p &&
    Number.isFinite(p.lon) &&
    Number.isFinite(p.lat) &&
    p.lon > 122 &&
    p.lon < 130 &&
    p.lat > 23 &&
    p.lat < 28;
  const routes = data.bus?.legs ?? [data.route];
  return (
    typeof data.name === "string" &&
    validCoord(data.to) &&
    routes.every(
      (r) =>
        r &&
        Number.isFinite(r.length) &&
        r.length >= 0 &&
        Array.isArray(r.path) &&
        r.path.length > 0 &&
        r.path.every(validCoord),
    ) &&
    (data.bus ? data.bus.legs[1] : data.route).length >= 1
  );
}
