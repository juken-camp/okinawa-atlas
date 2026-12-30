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
    const margin = 0.35 - maxLag(metresPerSecond);
    let offset = limit(
      wrap(mean - local),
      Math.max(-1.2, Math.min(entry, next, exit) - margin),
      Math.min(1.2, Math.max(entry, next, exit) + margin),
    );
    if (lift > 0) {
      // More of the route is visible from above, including the approach.
      const upper = path.meanYaw(
        fraction + (car ? 4 : 3) / length,
        Math.max(radius, car ? 15 : 8) / length,
      );
      offset = mix(offset, limit(wrap(upper - local), -1.4, 1.4), lift);
    }
    return { lane, yaw: local + offset, turn };
  }
  const gaze = azimuth + turn * (car ? 0.49 : 0.41);
  const upper = tangent(7, 15);
  const yaw =
    gaze + lift * wrap((upper.lengthSq() > 0.1 ? yawOf(upper) : gaze) - gaze);
  return { lane, yaw, turn };
}

export function steadyCamera() {
  let heading = 0,
    elevation = 0,
    station = 0,
    travelSpeed = 0,
    lastTarget = 0,
    lastGrade = 0,
    valid = false;
  return {
    reset() {
      valid = false;
    },
    // A rate change at rest must not pan the paused image. Once moving,
    // let the look-ahead window adapt without altering travel or the clock.
    speed(target: number, m: number, dt: number) {
      if (!valid) travelSpeed = target;
      else if (m !== station) {
        const w = 1 - Math.exp(-dt / 170 - Math.abs(m - station) / 10);
        travelSpeed = mix(travelSpeed, target, w);
      }
      return travelSpeed;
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
      if (direct) {
        heading = yaw;
        elevation = grade;
      } else if (delta > 0.00001) {
        // Express the response in elapsed time and travelled metres. At
        // fast-forward speeds never look back down a lane we already left.
        const w = 1 - Math.exp(-dt / 94 - delta / 3.7);
        const da = wrap(yaw - heading);
        const lag = maxLag(travelSpeed);
        heading = yaw - limit(da * (1 - w), -lag, lag);
        elevation = mix(
          elevation,
          grade,
          1 - Math.exp(-dt / 168 - delta / 6.35),
        );
      } else if (yaw !== lastTarget || grade !== lastGrade) {
        // Preserve the lag at a paused bend through a round trip overhead.
        // Snapping to the new target on lift used to add up to 9° at once.
        heading += wrap(yaw - lastTarget);
        elevation += grade - lastGrade;
      }
      valid = true;
      station = m;
      lastTarget = yaw;
      lastGrade = grade;
      return { heading, grade: elevation };
    },
  };
}

export function smoothReturn() {
  let savedYaw = 0,
    savedTilt = 0,
    elapsed = 0,
    duration = 0;
  return {
    start(yaw: number, tilt: number, reduced: boolean) {
      savedYaw = wrap(yaw);
      savedTilt = tilt;
      elapsed = 0;
      duration =
        reduced || !(yaw || tilt) ? 0 : 235 + 235 * Math.hypot(savedYaw, tilt);
    },
    cancel() {
      duration = 0;
    },
    get active() {
      return elapsed < duration;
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
