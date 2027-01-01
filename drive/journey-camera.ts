import { MathUtils, Vector3 } from "three";

type Path = {
  at: (fraction: number) => Vector3;
  meanYaw?: (center: number, radius: number) => number;
  length: number;
};
const limit = MathUtils.clamp;
const mix = MathUtils.lerp;
// Share a 20° allowance with the turn damper. At fast-forward speeds
// the spatial average does more of the work and the camera lags less.
const maxLag = (metresPerSecond: number) => 0.16 / (1 + metresPerSecond / 100);
// A half-second at 55 km/h already covers nearly eight metres.
const fastDrive = (kph: number) => MathUtils.smoothstep(kph, 55, 75);
export const laneReach = 1.56;
export const wrap = (radians: number) =>
  Math.atan2(Math.sin(radians), Math.cos(radians));

// Projected distance along the actual polyline, shared by playback,
// live street labels, the building clearance test and offline QA.
export function cameraPath(points: Vector3[]) {
  // Integrate unwrapped headings along the path once. Averaging these
  // angles keeps the pan from accelerating through the middle of a sharp
  // bend. Each averaging window needs just two lookups at any speed.
  const lengths = [0],
    integral = [0];
  let first = 0,
    yaw = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const step = a.distanceTo(b);
    if (step) {
      yaw += wrap(Math.atan2(a.x - b.x, a.z - b.z) - yaw);
      if (!lengths[i - 1]) first = yaw;
    }
    lengths.push(lengths[i - 1] + step);
    integral.push(integral[i - 1] + yaw * step);
  }
  const size = lengths[lengths.length - 1];
  function segment(d: number) {
    let lo = 0,
      hi = points.length - 1;
    while (hi - lo > 1) {
      const mid = (hi + lo) >> 1;
      if (lengths[mid] < d) lo = mid;
      else hi = mid;
    }
    return lo;
  }
  const weight = (d: number, i: number) =>
    (d - lengths[i]) / (lengths[i + 1] - lengths[i] || 1);
  function at(t: number) {
    if (!size) return points[0].clone();
    const d = limit(t, 0, 1) * size;
    const i = segment(d);
    return points[i].clone().lerp(points[i + 1], weight(d, i));
  }
  function area(d: number) {
    // Extend the end bearings past the route, never the observer's position.
    if (d <= 0) return first * d;
    if (d >= size) return integral[integral.length - 1] + yaw * (d - size);
    const i = segment(d);
    return mix(integral[i], integral[i + 1], weight(d, i));
  }
  function meanYaw(center: number, radius: number) {
    const m = center * size,
      r = radius * size;
    return r > 0 ? (area(m + r) - area(m - r)) / (2 * r) : first;
  }
  return { lengths, size, at, meanYaw };
}

// In a bend the driver's eyes lead the vehicle. Keep the lane position
// local and the look direction separate, including the last metres of a
// short path and the point where a route turns back on itself.
export function bearings(
  path: Path,
  fraction: number,
  car: boolean,
  speed: number,
  lift: number,
  metresPerSecond = 0,
) {
  const { at, length } = path;
  const tangent = (behind: number, ahead: number) => {
    const v = at(limit(fraction + ahead / length, 0, 1)).sub(
      at(limit(fraction - behind / length, 0, 1)),
    );
    return v.setY(0).normalize();
  };
  const lane = tangent(laneReach, laneReach);
  const near = tangent(car ? 2.4 : 1.76, car ? 3.34 : 2.44);
  const ahead = car
    ? limit(speed * 0.185 + 3.3, 5.5, 14.5)
    : limit(speed * 0.42 + 2.71, 3, 7);
  const distant = tangent(1.15, ahead);
  if (lane.lengthSq() < 0.1) lane.copy(distant);
  if (lane.lengthSq() < 0.1) lane.z = -1;
  if (near.lengthSq() < 0.1) near.copy(lane);
  const yawOf = (v: Vector3) => Math.atan2(-v.x, -v.z);
  const azimuth = yawOf(near);
  const turn = limit(wrap(yawOf(distant) - azimuth), -0.67, 0.67);
  if (path.meanYaw && metresPerSecond > 0 && length > 0) {
    const scale = car ? 1 : 2 / 3;
    const radius = scale * limit(1.55 * Math.sqrt(metresPerSecond), 3.5, 38);
    const lead = Math.min(car ? 11 : 2.7, radius * 0.62);
    const mean = path.meanYaw(fraction + lead / length, radius / length);
    // A wide window alone can point between streets on a switchback.
    // Follow the near and far exits. Allow the near edge of the window
    // to lead the lane slightly so the guide stays in view at the apex.
    const local = yawOf(lane);
    const horizon = tangent(0, car ? 30 : 12);
    const exit = horizon.lengthSq() ? wrap(yawOf(horizon) - local) : 0;
    const next = distant.lengthSq() ? wrap(yawOf(distant) - local) : 0;
    const entry = limit(next, -0.22, 0.22);
    let lo = Math.min(entry, next, exit),
      hi = Math.max(entry, next, exit);
    // A broad fast-forward window can still look along the approach
    // after rounding a corner. Use the first few metres ahead and the
    // far exit as the field of view moves onto the outgoing street.
    const fast = MathUtils.smoothstep(metresPerSecond, 45, 75);
    if (fast) {
      const front = tangent(0, car ? 3 : 2.5);
      const close = front.lengthSq() ? wrap(yawOf(front) - local) : 0;
      lo = mix(lo, Math.min(close, exit), fast);
      hi = mix(hi, Math.max(close, exit), fast);
    }
    const margin = 0.35 - maxLag(metresPerSecond);
    let offset = limit(
      wrap(mean - local),
      limit(lo - margin, -1.2, 1.2),
      limit(hi + margin, -1.2, 1.2),
    );
    const level = offset;
    if (lift > 0) {
      // More of the route is visible from above, including the approach.
      const upper = path.meanYaw(
        fraction + (car ? 4 : 3) / length,
        Math.max(radius, car ? 15 : 8) / length,
      );
      offset = mix(offset, limit(wrap(upper - local), -1.4, 1.4), lift);
    }
    return { lane, yaw: local + offset, turn, liftTurn: offset - level };
  }
  const gaze = azimuth + turn * (car ? 0.49 : 0.41);
  const upper = tangent(7, 15);
  const yaw =
    gaze + lift * wrap((upper.lengthSq() > 0.1 ? yawOf(upper) : gaze) - gaze);
  return { lane, yaw, turn, liftTurn: yaw - gaze };
}

// Keep a point on the outgoing street within the narrow phone view.
function lookAhead(
  path: Path, fraction: number, yaw: number, reach: number,
  margin: number, maximum: number,
) {
  const ahead = path.at(Math.min(1, fraction + reach / path.length))
    .sub(path.at(fraction));
  if (ahead.lengthSq() <= 0.001) return 0;
  const angle = wrap(Math.atan2(-ahead.x, -ahead.z) - yaw);
  return limit(angle - limit(angle, -margin, margin), -maximum, maximum);
}

// The one-minute overview can cover more than 40 metres per frame on a
// long island journey. Spend a little more of its minute on bends. The
// integral is fixed to the route, so a seek works in either direction.
type Minute = { time: Float64Array; weight: number };
const minutePlans = new WeakMap<Path, Minute | null>();

function minutePlan(path: Path) {
  if (!path.meanYaw || path.length <= 9000) return;
  const cached = minutePlans.get(path);
  if (cached !== undefined) return cached;
  const n = Math.min(32768, Math.ceil(path.length / 6));
  const time = new Float64Array(n + 1);
  const radius = 12 / path.length;
  let yaw = path.meanYaw(radius / 2, radius);
  for (let i = 1; i <= n; i++) {
    const next = path.meanYaw(i / n + radius / 2, radius);
    // A small wiggle should cost much less than a right-angle turn.
    time[i] = time[i - 1] + (next - yaw) ** 2;
    yaw = next;
  }
  // Fade this in from five to ten metres per frame at 30 fps.
  const weight = MathUtils.smoothstep(path.length, 9000, 18000);
  // Keep the increase on straights below 27%, even on winding routes.
  const scale = weight * Math.min(n / (20 * path.length), 0.27 / (time[n] || 1));
  const plan = time[n] * scale > 0.001 ? { time, weight } : null;
  if (plan)
    for (let i = 1; i <= n; i++) time[i] = i / n + time[i] * scale;
  minutePlans.set(path, plan);
  return plan;
}

function minuteStation(time: Float64Array, from: number, ms: number) {
  if (from >= 1 || !ms) return from;
  const n = time.length - 1;
  const index = from * n;
  let lo = Math.floor(index), hi = n;
  const current = mix(time[lo], time[lo + 1], index - lo);
  const target = current + (ms / 60000) * time[n];
  if (target >= time[n] - 1e-11) return 1;
  while (hi - lo > 1) {
    const mid = (hi + lo) >> 1;
    if (time[mid] < target) lo = mid;
    else hi = mid;
  }
  return (lo + (target - time[lo]) / (time[hi] - time[lo])) / n;
}

export function steadyCamera() {
  let heading = 0,
    elevation = 0,
    station = 0,
    travelSpeed = 0,
    lookKph = 0,
    nearWeight = 0,
    minuteWeight = 0,
    swayRate = 1,
    lastTarget = 0,
    lastGrade = 0,
    valid = false;
  let seeking = false, retain = 0, yawOffset = 0;
  // Test a station without committing the camera's damping state. Only the
  // accepted station may advance the vehicle, the street clock and sound.
  function easeRate(previous: number, target: number, m: number, dt: number) {
    if (!valid) {
      if (!retain || target === previous) return target;
      // Blend positive speeds proportionally. Let repeated tiny nudges
      // shed the old look-ahead over distance as well as a single move.
      const weight = Math.min(retain ** 1.5, MathUtils.smootherstep(retain, 0, 1));
      return target && previous
        ? target * (previous / target) ** weight
        : mix(target, previous, weight);
    }
    if (previous === target || m === station) return previous;
    const w = 1 - Math.exp(-dt / 170 - Math.abs(m - station) / 10);
    return mix(previous, target, w);
  }
  function previewHeading(
    yaw: number, delta: number, speed: number, dt: number, instant: boolean,
  ) {
    if (!valid || delta > 24) return yaw;
    // Keep the paused yaw offset through a round trip overhead, including
    // a reduced-motion preview that just limited an automatic turn.
    if (delta <= 0.00001 && (!instant || nearWeight > 0.001))
      return heading + wrap(yaw - lastTarget);
    if (instant) return yaw;
    const lag = maxLag(speed);
    const residual = wrap(yaw - heading) * Math.exp(-dt / 94 - delta / 3.7);
    return yaw - limit(residual, -lag, lag);
  }
  return {
    reset() {
      valid = seeking = false;
      retain = yawOffset = 0;
    },
    seek() {
      seeking = true;
    },
    // A rate change at rest must not pan the paused image. Once moving,
    // let the look-ahead window adapt without altering travel or the clock.
    speed(target: number, m: number, dt: number) {
      travelSpeed = easeRate(travelSpeed, target, m, dt);
      return travelSpeed;
    },
    follow(path: Path, from: number, frame: {
      car: boolean; kph: number; lift: number; rate: number; total: number;
      elapsed: number; dt: number; instant: boolean;
    }) {
      const { car, kph, lift, rate, total, elapsed, dt, instant } = frame;
      if (seeking) {
        // Coalesced slider events refer to the last point actually shown.
        // A nearby nudge should not discard the whole paused look-ahead.
        const distance = Math.abs(from * path.length - station);
        retain = valid && !instant ? Math.max(0, 1 - distance / 4) : 0;
        valid = seeking = false;
      }
      const factor = rate || total / 60;
      const target = (kph * factor) / 3.6;
      // Smooth playback, real time and the one-minute preview keep their
      // normal clock. Shorten long fast-forward steps during stalls and
      // discard the excess so the next frame starts at the displayed point.
      const delay = rate >= 5 ? MathUtils.smoothstep(elapsed, 70, 130) : 0;
      const fast = delay * MathUtils.smoothstep(target, 25, 55);
      let time = elapsed;
      if (delay) {
        const metres = (car ? 20 : 3) + 3 * Math.sqrt(target);
        const safe = limit(1000 * metres / target, elapsed / rate, elapsed);
        time = mix(elapsed, safe, delay);
      }
      const plan = rate === 0 ? minutePlan(path) : undefined;
      const next = plan
        ? minuteStation(plan.time, from, elapsed)
        : Math.min(1, from + (time * factor) / 1000 / total);
      const sample = (fraction: number) => {
        const m = fraction * path.length;
        const speed = easeRate(travelSpeed, target, m, dt);
        // The look-ahead tangent and vehicle bank also depend on the
        // physical speed. Keep the paused pose when that input changes.
        const pace = easeRate(lookKph, kph, m, dt);
        const pose = bearings(path, fraction, car, pace, lift, speed);
        // A long preview window can aim past a junction. Ease the gaze
        // back toward the nearer exit and keep that pose on pause.
        const near = easeRate(nearWeight, Math.min(1, 2 * fast), m, dt);
        if (near > 0.001 && lift < 1) {
          // The minimum real-time step is longer at high driving speeds.
          // Leave room for that turn before adding a view of the exit.
          const reach = car ? 18 + 4 * fastDrive(pace) : 9;
          const correction = 0.4 - 0.1 * MathUtils.smoothstep(pace, 35, 75);
          pose.yaw += near * (1 - lift) * lookAhead(
            path, fraction, pose.yaw, reach, 0.14, correction,
          );
        }
        return { fraction, speed, pace, near, ...pose };
      };
      let step = sample(next);
      // Equal speed and the explicit one-minute preview have fixed timing.
      // At high preview rates keep the normal 37° allowance. Tighten
      // it to 25° when a slow display has to cover a long distance.
      if (valid && rate > 1 && next > from) {
        const metres = (next - from) * path.length;
        const budget = limit(
          0.27 + 0.0055 * metres + 0.0006 * dt, 0.3, mix(0.65, 0.43, fast),
        );
        const fits = (test: typeof step) => {
          const delta = Math.abs(test.fraction * path.length - station);
          const yaw = previewHeading(test.yaw, delta, test.speed, dt, instant);
          return Math.abs(wrap(yaw - heading)) <= budget;
        };
        // Two parallel streets can face the same way across a pair of
        // turns. Check inside a long step before accepting its endpoint.
        const normal = Math.min(next, from + elapsed / 1000 / total);
        let high = next;
        if (fast) {
          const count = Math.min(16, Math.ceil(metres / (car ? 8 : 4)));
          for (let i = 1; i < count; i++) {
            const probe = mix(normal, next, i / count);
            if (!fits(sample(probe))) {
              high = probe;
              break;
            }
          }
        }
        if (high < next || !fits(step)) {
          // Keep at least a real-time step, even at a hairpin.
          step = sample(normal);
          for (let i = 0; i < 6; i++) {
            const mid = sample((step.fraction + high) / 2);
            if (fits(mid)) step = mid;
            else high = mid.fraction;
          }
        }
      }
      // At intermediate preview speeds the steering wheel can hide the
      // only visible part of a turn. Once the station is chosen, allow
      // four degrees toward the outgoing street.
      if (car && lift < 1 && step.speed > 23 && step.speed < 75) {
        const weight = (1 - lift) * MathUtils.smoothstep(step.speed, 23, 40)
          * (1 - MathUtils.smoothstep(step.speed, 45, 75));
        step.yaw += weight * lookAhead(path, step.fraction, step.yaw, 18, 0.28, 0.07);
      }
      minuteWeight = easeRate(
        minuteWeight, plan?.weight ?? 0, step.fraction * path.length, dt,
      );
      if (minuteWeight > 0.001 && lift < 1) {
        step.yaw += minuteWeight * (1 - lift) * lookAhead(
          path, step.fraction, step.yaw, car ? 18 : 9, 0.27, 0.4,
        );
      }
      travelSpeed = step.speed;
      lookKph = step.pace;
      nearWeight = step.near;
      if (retain) {
        // Preserve only existing lag, without overshooting a reversed seek.
        const back = wrap(heading - step.yaw);
        yawOffset = retain ** 2 * limit(
          wrap(heading - lastTarget), Math.min(0, back), Math.max(0, back),
        );
        if (yawOffset && lift < 1) {
          const reach = car ? 18 : 9;
          const previous = lookAhead(path, station / path.length, heading, reach, 0.35, Math.PI);
          const toward = lookAhead(
            path, step.fraction, step.yaw + yawOffset, reach,
            0.35 + Math.abs(previous), Math.abs(yawOffset),
          );
          if (toward * yawOffset < 0) yawOffset += (1 - lift) * toward;
        }
      }
      // Changing rates while paused must not shift a walker's feet or head.
      swayRate = easeRate(swayRate, factor, step.fraction * path.length, dt);
      return { ...step, factor, swayRate, paced: !!plan };
    },
    advance(
      yaw: number,
      grade: number,
      m: number,
      dt: number,
      instant: boolean,
    ) {
      const delta = Math.abs(m - station);
      const direct = !valid || instant || delta > 24;
      const next = previewHeading(yaw, delta, travelSpeed, dt, instant);
      // Even the real-time minimum step can overshoot a tight bend.
      // Bound the excess while advancing, including reduced motion.
      // A direct seek resets validity so it goes straight to its target.
      if (valid && nearWeight > 0.001 && delta > 0.00001) {
        const turn = wrap(next - heading);
        // A half-second step at 80 km/h advances at least eleven metres.
        // Allow four more degrees to keep up with the exit on a phone.
        const peak = 0.53 + 0.07 * fastDrive(lookKph);
        heading = next - nearWeight * limit(
          turn - limit(turn, -peak, peak), -0.48, 0.48,
        );
      } else heading = next + yawOffset;
      if (direct) {
        elevation = grade + retain ** 2 * (elevation - lastGrade);
      } else if (delta > 0.00001) {
        elevation = mix(
          elevation,
          grade,
          1 - Math.exp(-dt / 168 - delta / 6.35),
        );
      } else if (grade !== lastGrade) {
        elevation += grade - lastGrade;
      }
      retain = yawOffset = 0;
      valid = true;
      station = m;
      lastTarget = yaw;
      lastGrade = grade;
      return { heading, grade: elevation };
    },
  };
}

// The lane clamp can hold the gaze before a turn, then release it all
// at once. Condition only the view, after accepting the playback step.
export function driverHeading(
  path: Path, t: number, heading: number, gaze: number, speed: number,
  near: number, lift: number, liftTurn: number,
) {
  const { meanYaw, length } = path;
  if (!meanYaw || !(length > 20 && speed > 23 && speed < 75) || lift === 1)
    return heading;
  // Match follow's intermediate preview range. Let the stall and lift
  // controls take over, and keep the requested orientation at both ends.
  const smooth = MathUtils.smoothstep;
  const power = smooth(speed, 23, 40) * (1 - smooth(speed, 45, 75))
    * (1 - smooth(near, 0, 0.15)) * (1 - lift)
    * smooth(length * Math.min(t, 1 - t), 0, 8);
  if (!power) return heading;
  const direction = meanYaw(t + 12 / length, 8 / length) -
    meanYaw(t - 12 / length, 8 / length);
  const bend = Math.abs(direction);
  const arc = smooth(bend, 0.45, 1) * (1 - smooth(bend, 2.1, 2.6));
  if (!arc) return heading;
  // Avoid leading into the wrong street on a hairpin or a pair of
  // opposing corners. The longer baseline must turn in the same direction.
  const sign = Math.sign(direction);
  const span = sign * (meanYaw(t + 18 / length, 5 / length) -
    meanYaw(t - 18 / length, 5 / length));
  const steer = arc * smooth(span, 0.3, 0.72) * (1 - smooth(span, 2.1, 2.5));
  if (!steer) return heading;
  // Overlap three azimuth windows to soften the entry and exit. Retain
  // part of the camera lag and limit the preview correction to 7 degrees.
  const r = 1.55 * Math.sqrt(speed) / length;
  const center = t + r * (0.56 - 0.055 * smooth(bend, 1.5, 1.86));
  const w = 0.84 * r, d = 0.32 * r;
  const target = (meanYaw(center - d, w) + 2 * meanYaw(center, w) +
    meanYaw(center + d, w)) / 4;
  const turn = wrap(target - heading + liftTurn) - 0.025 * wrap(gaze - heading);
  // Never turn away from the bend. A contrary correction could add
  // its entire angle to the next display step after a long frame.
  return heading + power * steer * (1 - smooth(Math.abs(turn), 0.3, 0.66))
    * sign * Math.min(0.12, 0.4 * (turn * sign + Math.hypot(turn, 0.045)));
}

export function advanceLift(
  current: number, high: boolean, dt: number, reduced: boolean,
) {
  if (reduced) return Number(high);
  // Preserve the 1.15 s ascent at normal frame rates. A delayed frame
  // should not cross a third of the height in a single jump.
  const step = limit(dt, 0, 120) / 1150;
  return limit(current + (high ? step : -step), 0, 1);
}

export function smoothReturn() {
  let savedYaw = 0,
    savedTilt = 0,
    alignFirst = false,
    elapsed = 0,
    duration = 0;
  return {
    start(yaw: number, tilt: number, reduced: boolean) {
      savedYaw = wrap(yaw);
      savedTilt = tilt;
      elapsed = 0;
      const distance = Math.hypot(savedYaw, tilt);
      // A small nudge (including one arrow-key press) can settle in
      // motion. From a side or rear view, show the route before moving.
      alignFirst = distance > MathUtils.degToRad(10);
      duration = reduced || !distance ? 0 : 235 + 235 * distance;
    },
    cancel() {
      duration = 0;
    },
    get active() {
      return elapsed < duration;
    },
    get aligning() {
      return alignFirst && elapsed < duration;
    },
    step(ms: number, travel = 0) {
      // When the route is already turning toward the front, avoid
      // adding a full return pan in the same direction on that frame.
      const budget = limit(ms, 0, 80);
      const spent = Math.max(0, -Math.sign(savedYaw) * wrap(travel)) * 230;
      elapsed = Math.min(
        duration,
        elapsed + Math.max(budget * 0.12, budget - spent),
      );
      // Integrate a smooth rise and fall over the outer quarters. The
      // constant middle speed keeps even a half turn below 250°/s.
      const t = duration ? elapsed / duration : 1;
      const edge = Math.min(t, 1 - t);
      const u = 4 * edge;
      const arc = edge < 0.25 ? 0.25 * u ** 3 * (1 - u * 0.5) : edge - 0.125;
      const factor = t < 0.5 ? 1 - arc / 0.75 : arc / 0.75;
      return { yaw: savedYaw * factor, tilt: savedTilt * factor };
    },
  };
}
