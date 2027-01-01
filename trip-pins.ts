import type { Point } from "./explore.ts";
import type { ParkingPlan } from "./parking-legs.ts";

export type StopPlan = ParkingPlan & { stop?: Point; stopIndex?: 0 | 1 };
export type TripEnd = "from" | "to" | "stop";
export type TripPin = TripEnd | "via";
export type LegPins = readonly [TripPin, TripPin];

// The pin controls in the results and map review refer to this leg.
// The controls beside the itinerary refer to the original endpoints.
export function legPins(p: StopPlan): LegPins {
  if (p.stop) return p.stopIndex === 1 ? ["stop", "to"] : ["from", "stop"];
  if (!p.via) return ["from", "to"];
  return !!p.motor !== !!p.parkingBack ? ["from", "via"] : ["via", "to"];
}

export function tripPoint(p: StopPlan, key: TripPin) {
  if (key === "stop") return p.stop;
  return key === "via" ? p.via : key === "from" ? p.origin : p.destination;
}

const usesCar = (p: StopPlan, reverse: boolean) =>
  p.via ? reverse !== !!p.parkingBack : !!p.motor;

// Editing an endpoint always changes the adjacent section, even when
// another tab is selected. Never compare a car leg as walking (or vice versa).
export function compareSection(p: StopPlan, key: TripEnd) {
  if (key === "stop") return;
  const reverse = key === "from";
  const anchor = p.via ?? p.stop ?? (reverse ? p.destination : p.origin);
  const motor = usesCar(p, reverse);
  const section: "駐車場" | "立ち寄り先" | undefined =
    p.via ? "駐車場" : p.stop ? "立ち寄り先" : undefined;
  return { anchor, motor, reverse, section } as const;
}

export function setTripPoint(p: StopPlan, key: TripPin, point: Point) {
  if (key === "stop") {
    if (!p.via && p.mode === "walk" && p.origin && p.destination) {
      if (!p.stop) p.stopIndex = 0;
      p.stop = point;
    }
    return;
  }
  if (key === "via") {
    // A relocated pin no longer establishes a surveyed lot, exit or price.
    if (p.via) p.via = {
      lon: point.lon, lat: point.lat, kind: "ピン", name: "駐車場付近（指定点）",
    };
    return;
  }
  if (key === "from") p.origin = point;
  else p.destination = point;
  if (p.stop) p.stopIndex = key === "from" ? 0 : 1;
  if (p.via) p.motor = usesCar(p, key === "from");
}

export function swapTrip(p: StopPlan) {
  [p.origin, p.destination] = [p.destination, p.origin];
  if (p.stop) p.stopIndex = 0;
  if (p.via) {
    p.parkingBack = !p.parkingBack;
    p.motor = !p.parkingBack;
  }
}
