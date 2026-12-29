import type { NearbyValue } from "./nearby.ts";
import { accessCheck } from "./route-access.ts";
import type { CarPark } from "./parking-search.ts";
import { walkingPoint, type Point } from "./explore.ts";
import { walkingTime } from "./commute.ts";

export type ParkingPlan = {
  origin?: Point;
  destination?: Point;
  via?: Point;
  motor?: boolean;
  mode?: "walk" | "bus" | "rail";
};

// Preserve the requested points when switching between the two legs.
// In particular the walk always starts at the parking point, even for
// one-way access roads. Never carry a car route into a walking request.
export function carDeparture(point: Point) {
  return point.carExit ? { ...point, ...point.carExit } : point;
}

export function parkingLeg({ origin, destination, via, motor, mode }: ParkingPlan) {
  if (!origin || !destination) return;
  if (!motor && mode === "walk")
    return { from: walkingPoint(via ?? origin), to: walkingPoint(destination) };
  return {
    from: motor ? carDeparture(origin) : (via ?? origin),
    to: motor && via ? via : destination,
  };
}

type Leg = NonNullable<NearbyValue>;
export type Option = {
  site: CarPark;
  car: Leg;
  walk: Leg;
  driving: number;
  walking: number;
  total: number;
  important: boolean;
  offsets: number[];
};
export function rankParks(
  sites: CarPark[],
  cars: NearbyValue[],
  walks: NearbyValue[],
  speed: number,
  pace: number,
) {
  const out: Option[] = [];
  const available = (r: NearbyValue): r is Leg =>
    !!r &&
    Number.isFinite(r.length) &&
    r.length >= 1 &&
    r.gaps.every((g) => g >= 0 && g <= 100) &&
    !accessCheck(r).dominant;
  if (
    !(speed > 0 && pace > 0) ||
    cars.length !== sites.length ||
    walks.length !== sites.length
  )
    return out;
  for (const [i, site] of sites.entries()) {
    const car = cars[i],
      walk = walks[i];
    if (site.restricted || !available(car) || !available(walk)) continue;
    const driving = Math.ceil((car.length * 60) / (1000 * speed));
    const walking = walkingTime(walk.length, pace);
    const important = accessCheck(car).important || accessCheck(walk).important;
    const offsets = [...car.gaps, ...walk.gaps].map((g) => Math.round(g));
    out.push({
      site,
      car,
      walk,
      driving,
      walking,
      total: driving + walking,
      important,
      offsets,
    });
  }
  return out;
}

export function orderParks(options: Option[], byWalk: boolean) {
  const time = (a: Option) => (byWalk ? a.walk.length : a.total);
  // A missing driveway can easily reverse the apparent order. Keep
  // candidates with large unmeasured segments at the end of each list.
  return [...options].sort(
    (a, b) =>
      Number(a.important) - Number(b.important) ||
      time(a) - time(b) ||
      a.walk.length - b.walk.length ||
      a.car.length - b.car.length,
  );
}

export const parkingColors = ["#145ab7", "#007253"] as const;
