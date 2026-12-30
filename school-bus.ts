import { todayJST } from "./calendar.ts";
import type { BusCheck } from "./bus-days.ts";
import type { Trip } from "./transit.ts";

type SchoolRecord = { check: BusCheck; manual: boolean };

// Today's undated map routes remain available for school journeys. A future
// date, a closure with no services or an expired calendar requires an explicit
// choice. Never put a manually opened reference route into a dated comparison.
export function schoolBusIndex(day: string | undefined, trips: Trip[], check?: BusCheck) {
  if (!check || !trips.length || trips[0].service) return 0;
  return day || !["current", "unavailable"].includes(check.state) ? -1 : 0;
}

// One per origin, accessibility setting and service day. Replacing the
// instance also invalidates responses that were in flight for the old day.
export class SchoolBuses {
  readonly requested?: string;
  readonly day: string;
  readonly routes = new Map<number, Trip | null>();
  readonly details = new Map<number, SchoolRecord>();

  constructor(requested?: string, today = todayJST()) {
    this.requested = requested && requested > today ? requested : undefined;
    this.day = this.requested ?? today;
  }

  matches(requested?: string, today = todayJST()) {
    const date = requested && requested > today ? requested : undefined;
    return this.requested === date && this.day === (date ?? today);
  }

  save(index: number, trips: Trip[] = [], check?: BusCheck) {
    if (!check || check.day !== this.day ||
        trips.some(t => t.kind !== "bus" || (t.service && t.service.day !== this.day))) return false;
    const manual = schoolBusIndex(this.requested, trips, check) < 0;
    this.details.set(index, { check, manual });
    this.routes.set(index, manual ? null : trips[0] ?? null);
    return true;
  }

  retry(index: number) {
    const check = this.details.get(index)?.check;
    return check?.state === "unavailable" || !!check?.mapMissing;
  }
}
