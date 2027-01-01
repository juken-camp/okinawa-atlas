import type { Coord, Route } from "../foot.ts";
export type Mode = "car" | "walk";

// No tokens, address strings, saved homes, notes or school records cross
// the player boundary. The embedded page only receives the selected trip.
export type Ride = {
  name: string;
  area: number;
  route: Route;
  to: Coord;
  mode: Mode;
  // Only a selected station can switch between its point and reviewed gate.
  stationGoal?: true;
  pilot?: boolean;
  noSteps?: boolean;
  walkPace?: number;
  carKph?: number;
  // Only the existence of the next leg is sent to the player.
  parkingAhead?: boolean;
  pickupAhead?: true;
};
export function nextParkingMode(ride: Ride): Mode | undefined {
  if (ride.parkingAhead) return "walk";
  if (ride.pickupAhead) return "car";
}
export type Signal =
  "ready" | "error" | "ended" | "parked" | "terrain" | "inset" | "rendering" | "painted";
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
    !["car", "walk"].includes(data.mode) ||
    (data.carKph !== undefined && ![20, 30, 40, 50].includes(data.carKph)) ||
    (data.walkPace !== undefined &&
      (!Number.isFinite(data.walkPace) ||
        data.walkPace < 20 ||
        data.walkPace > 200)) ||
    (data.stationGoal !== undefined &&
      (data.stationGoal !== true || data.pilot || data.parkingAhead || data.pickupAhead || data.area !== 0)) ||
    (data.parkingAhead !== undefined &&
      (typeof data.parkingAhead !== "boolean" ||
        (data.parkingAhead && (data.mode !== "car" || data.pilot)))) ||
    (data.pickupAhead !== undefined &&
      (data.pickupAhead !== true || data.mode !== "walk" || data.pilot ||
        data.parkingAhead !== undefined)) ||
    "bus" in data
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
  const route = data.route;
  return (
    typeof data.name === "string" &&
    validCoord(data.to) &&
    !!route &&
    Number.isFinite(route.length) &&
    route.length >= 1 &&
    Array.isArray(route.path) &&
    route.path.length >= 2 &&
    route.path.every(validCoord) &&
    Array.isArray(route.gaps) &&
    route.gaps.length === 2 &&
    route.gaps.every((gap) => Number.isFinite(gap) && gap >= 0)
  );
}
