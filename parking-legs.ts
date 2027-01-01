import type { DisplayRoute } from "./map-state.ts";
import type { NearbyValue } from "./nearby.ts";
import { accessCheck } from "./route-access.ts";
import type { CarPark } from "./parking-search.ts";
import { routeLocation, walkingPoint, type Point } from "./explore.ts";
import { walkingTime } from "./commute.ts";

export type ParkingPlan = {
  origin?: Point;
  destination?: Point;
  via?: Point;
  parkingBack?: boolean;
  motor?: boolean;
  mode?: "walk" | "bus" | "rail";
};

// Preserve the requested points when switching between the two legs.
// Outbound: car to the lot, then on foot. Return: walk back to the
// lot, then recalculate from its exit, never reverse the outbound line.
export function carDeparture(point: Point) {
  return point.carExit ? { ...point, ...point.carExit } : point;
}

export const parkingOrder = (back?: boolean) =>
  back ? (["walk", "car"] as const) : (["car", "walk"] as const);

export function parkingLeg({ origin, destination, via, parkingBack, motor, mode }: ParkingPlan) {
  if (!origin || !destination) return;
  if (via && parkingBack)
    return motor
      ? { from: carDeparture(via), to: destination }
      : { from: walkingPoint(origin), to: walkingPoint(via) };
  if (!motor && mode === "walk")
    return { from: walkingPoint(via ?? origin), to: walkingPoint(destination) };
  return {
    from: motor ? carDeparture(origin) : (via ?? origin),
    to: motor && via ? via : destination,
  };
}

// Match each candidate to exactly the same directed request as its
// detailed leg. On return trips, only the car departs from the exit.
export function parkingQueryLeg(
  from: Point, to: Point, sites: CarPark[], motor: boolean, back: boolean,
) {
  const reverse = motor === back;
  const anchor = reverse ? to : from;
  const fixed = motor ? (back ? anchor : carDeparture(anchor)) : walkingPoint(anchor);
  return {
    from: routeLocation(fixed),
    targets: sites.map(({ point }) =>
      routeLocation(motor ? (back ? carDeparture(point) : point) : walkingPoint(point)),
    ),
    reverse, motor,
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

export const parkingColors = { car: "#145ab7", walk: "#007253" } as const;

// Frame the full walk plus both disconnected access points. An exit
// can be on the far side of a lot. Never draw the unmeasured gap.
export function parkingBounds({ from, to, legs, parking }: DisplayRoute) {
  const { back, around, point } = parking!;
  const walk = legs[back ? 0 : 1];
  const drive = legs[back ? 1 : 0];
  const shared = back && point.carExit ? [point, point.carExit] : [point];
  if (around)
    return [...shared, ...walk.path, back ? from : to, back ? drive.path[0] : drive.path.at(-1)!];
  return [...shared, from, ...drive.path, ...walk.path, to];
}
