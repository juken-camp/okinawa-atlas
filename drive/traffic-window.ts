import { trafficArrival, type LaneSamples, type TrafficEntry } from "./flow.ts";
import { allowOncoming, UNPAVED } from "./street-profile.ts";

type Frame = {
  path: LaneSamples["at"];
  walk: boolean;
  cursor: number;
  seconds: number;
  pace: number;
  decisions: Map<number, { keep: boolean; held: boolean }>;
};

// Leave room for a complete pass on this stretch of road. A car with a
// visible endpoint would appear or disappear in the middle of the street.
// Test both ends even after seeking into a pass, while preserving every
// per-frame road, pose and walking clearance check in traffic.ts.
export function trafficWindows() {
  let last: Frame | undefined;
  // One-metre samples stay within the live width/tag data around the
  // observer. Share them across cars for this update only.
  const reach = 230;
  const cells = new Uint8Array(2 * reach + 1);
  return (
    route: LaneSamples,
    cursor: number,
    seconds: number,
    walk: boolean,
    pace: number,
  ) => {
    const { at, length, widthAt, tagsAt } = route;
    const prior = last?.path === at && last.walk === walk ? last : undefined;
    const dt = seconds - (prior?.seconds ?? 0);
    const live = prior && dt >= 0 && dt < 0.75 && cursor >= prior.cursor;
    const changed = !!live && Math.abs(pace - prior.pace) > 0.01;
    const decisions: Frame["decisions"] = new Map();
    last = { path: at, walk, cursor, seconds, pace, decisions };
    const first = Math.floor(cursor) - reach;
    cells.fill(0);
    function clear(m: number) {
      const i = m - first;
      if (!cells[i]) {
        const w = widthAt(m), bits = tagsAt(m);
        const legal = Number.isFinite(w) && allowOncoming(w, bits) && !(bits & UNPAVED);
        cells[i] = legal ? 1 : 2;
      }
      return cells[i] === 1;
    }
    const atM = (m: number) => at(Math.min(1, Math.max(0, m / length)));
    function safePass(car: TrafficEntry) {
      if (!walk || car.direction < 0) return true;
      const t = trafficArrival(car, cursor - seconds * pace, pace);
      const m = cursor + (t - seconds) * pace;
      if (t < 0 || m < 0 || m > length) return true;
      // A walker on the inside of a sharp left turn cuts across a longer
      // car's swept path, even when the nominal lane offsets are separated.
      // Avoid scheduling the overtake at this corner.
      const p = atM(m);
      const a = p.clone().sub(atM(m - 8)).setY(0).normalize();
      const b = atM(m + 8).sub(p).setY(0).normalize();
      return a.z * b.x <= a.x * b.z || a.dot(b) >= 0.5;
    }
    function distant(car: TrafficEntry, edge: number) {
      const t = trafficArrival(car, edge);
      const eye = cursor + (t - seconds) * pace;
      if (t < -0.2 || eye > length + 4 || Math.abs(edge - eye) > 120) return true;
      // A winding route can fold back within a few metres of the observer.
      const offset = atM(edge).sub(atM(eye)).setY(0);
      const gap = offset.length() * 69;
      if (gap < 27) return false;
      if (gap > 60) return true;
      const forward = atM(eye + 4).sub(atM(eye - 2)).setY(0);
      const facing = offset.dot(forward) / (offset.length() * forward.length() || 1);
      // A car that has just passed a walker stays in the middle of the
      // view longer. Allow it more room to recede before leaving the road.
      if (car.direction > 0 && facing > 0.9) return false;
      return gap > 44 || facing < 0.25;
    }
    function safeEnd(car: TrafficEntry, side: -1 | 1) {
      const start = Math.round(car.station);
      for (let m = start; m >= first && m <= first + 2 * reach; m += side) {
        if (m < 0 || m > length) return distant(car, side < 0 ? 3.1 : length - 3.1);
        // The furthest test on each side in vehiclePose is 2.9 m from
        // the centre. Place the boundary midway between adjacent samples.
        if (!clear(m)) return distant(car, m - side * (2.9 + 0.5));
      }
      return true;
    }
    return (car: TrafficEntry) => {
      // A deliberate pace change cannot retroactively move the start of a
      // nearby pass. Hold its decision only while the same legal run lasts.
      const prev = live ? prior.decisions.get(car.id) : undefined;
      const nearby = changed &&
        at(car.station / length).distanceToSquared(at(cursor / length)) < (52 / 69) ** 2;
      const held = !!prev && (prev.held || nearby);
      const keep = held
        ? prev.keep
        : safeEnd(car, -1) && safeEnd(car, 1) && safePass(car);
      decisions.set(car.id, { keep, held });
      return keep;
    };
  };
}
