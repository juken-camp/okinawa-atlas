import {
  oncomingGap,
  routeStyle,
  trafficArrival,
  type LaneSamples,
  type TrafficEntry,
} from "./flow.ts";
import { allowOncoming, UNPAVED } from "./street-profile.ts";

type Approach = { edge: number; span: number; delay: number };
type WindowCar = TrafficEntry & { approach?: Approach };

type Frame = {
  path: LaneSamples["at"];
  walk: boolean;
  cursor: number;
  seconds: number;
  pace: number;
  decisions: Map<number, { keep: boolean; held: boolean; approach?: Approach }>;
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
    // Standalone snapshots can have a clock but no viewer velocity.
    // Use the same speeds as the player (metres/second). Zero is a
    // legitimate stationary observer and must stay zero.
    pace = walk ? 80 / 60 : 30 / 3.6,
    style = routeStyle(route.at(0)),
  ) => {
    const { at, length, widthAt, tagsAt } = route;
    const prior = last?.path === at && last.walk === walk ? last : undefined;
    const dt = seconds - (prior?.seconds ?? 0);
    const live = prior && dt >= 0 && dt < 0.75 && cursor >= prior.cursor;
    // Preserve an active trajectory across a low frame rate or fast-forward.
    // A backwards seek or a jump unrelated to the replay clock starts over.
    const advancing = prior && dt >= 0 && cursor >= prior.cursor && (
      live ||
      Math.abs(cursor - prior.cursor - pace * dt) < 0.001 ||
      Math.abs(cursor - prior.cursor - prior.pace * dt) < 0.001
    );
    const changed = !!advancing && Math.abs(pace - prior.pace) > 0.01;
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
    function distant(car: TrafficEntry, edge: number, shift = 0) {
      const t = trafficArrival(car, edge - shift);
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
    const margin = 2.9 + 0.5;
    function safeEnd(car: WindowCar, side: -1 | 1) {
      const start = Math.round(car.station);
      for (let m = start; m >= first && m <= first + 2 * reach; m += side) {
        if (m < 0 || m > length) return distant(car, side < 0 ? 3.1 : length - 3.1);
        // The furthest test on each side in vehiclePose is 2.9 m from
        // the centre. Place the boundary midway between adjacent samples.
        if (!clear(m)) {
          const edge = m - side * margin;
          return distant(car, edge, car.approach?.edge === edge ? car.approach.delay : 0);
        }
      }
      return true;
    }
    // When the road narrows behind a walker, an otherwise omitted car
    // can still make a complete pass by approaching the end more slowly.
    // Reconstruct the same stretch from the unadjusted position on seeks.
    const maxLag = 60;
    function plan(car: TrafficEntry): Approach | undefined {
      // Only the selectable walking speeds have a predictable approach.
      if (pace < 1 / 3.6 || pace > 12 / 3.6) return;
      let m = Math.floor(car.station);
      if (m < 0 || m > length) return;
      if (clear(m)) {
        while (m >= Math.max(first, 0) && clear(m)) m--;
      } else {
        // Its unadjusted position may already be beyond the narrow point.
        const limit = Math.min(length, first + 2 * reach, m + maxLag + 4);
        while (m <= limit && !clear(m)) m++;
        if (m > limit) return;
        m--;
      }
      if (m < 0 || m < first) return;
      const edge = m + margin;
      const exit = trafficArrival(car, edge);
      const gap = cursor + (exit - seconds) * pace - edge;
      if (gap < 1 || gap > 27 || distant(car, edge)) return;
      let top = m + 1;
      const limit = Math.min(length, first + 2 * reach, edge + 124);
      while (top <= limit && clear(top)) top++;
      const span = Math.min(120, top - margin - edge);
      // Avoid moving a car backwards at replay time zero.
      if (span < 55 || car.station + car.distance < edge + span) return;

      // Distances are in metres. Reserve 17 m at the estimated exit. Keep the
      // nominal position in the same blocked gap until the car has left.
      let delay = Math.min(maxLag, m, span / 2, oncomingGap(car.id, style) - 17);
      for (let j = m - 1; j >= Math.max(0, m - delay - 4); j--) {
        if (clear(j)) {
          delay = m - j - 5;
          break;
        }
      }
      if (delay <= 0) return;
      // Keep even the unadjusted sample within trafficFlow's 93 m rear
      // limit. A shorter delay can only make the observer arrive earlier.
      const late = trafficArrival(car, edge - delay);
      const rear = cursor + (late - seconds) * pace - edge;
      delay = Math.min(delay, Math.floor(90 - rear));
      if (delay <= 0 || car.station < edge - delay - 2 || !distant(car, edge, delay)) return;
      return { edge, span, delay };
    }
    function approach(car: TrafficEntry): WindowCar {
      if (!walk || car.direction > 0) return car;
      const prev = advancing ? prior.decisions.get(car.id) : undefined;
      // A pace adjustment may change visibility, but must not advance a
      // braking car by the metres it has already given up.
      const ramp = prev ? prev.approach : plan(car);
      if (!ramp) return car;
      const { edge, span, delay } = ramp;
      // Once the unadjusted car has left the legal stretch the pose test
      // stops recording it. A new walking pace must not resurrect a car
      // that missed the approach. A direct seek still reconstructs it.
      if (
        !prev && advancing && car.station < edge + 1 &&
        prior.seconds > trafficArrival(car, edge + span)
      ) return car;
      // Subtract a quadratic lag from the odometer and use its derivative
      // for sound and speed. With delay <= span/2, exit speed is at least
      // one third of cruising speed. Cover the half-metre sampling error.
      if (car.station < edge - delay - 2) return car;
      const p = Math.max(0, (edge + span - car.station) / (span + delay));
      const shift = delay * p * p;
      return {
        ...car,
        approach: ramp,
        station: car.station + shift,
        distance: car.distance - shift,
        speed: car.speed * (1 - (2 * delay * p) / (span + delay)),
      };
    }
    const admit = (car: WindowCar) => {
      // A deliberate pace change cannot retroactively move the start of a
      // nearby pass. Hold its decision only while the same legal run lasts.
      const prev = live || (car.approach && advancing)
        ? prior?.decisions.get(car.id)
        : undefined;
      const nearby = changed &&
        at(car.station / length).distanceToSquared(at(cursor / length)) < (52 / 69) ** 2;
      const held = !!prev && (prev.held || nearby);
      const keep = held
        ? prev.keep
        : safeEnd(car, -1) && safeEnd(car, 1) && safePass(car);
      decisions.set(car.id, { keep, held, approach: car.approach });
      return keep;
    };
    return Object.assign(admit, { approach });
  };
}
