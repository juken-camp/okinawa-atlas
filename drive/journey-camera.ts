import { MathUtils, Vector3 } from "three";

type Path = { at: (fraction: number) => Vector3; length: number };
const limit = MathUtils.clamp;
const mix = MathUtils.lerp;
export const laneReach = 1.56;
export const wrap = (radians: number) =>
  Math.atan2(Math.sin(radians), Math.cos(radians));

// Projected distance along the actual polyline, shared by playback,
// live street labels, the building clearance test and offline QA.
export function cameraPath(points: Vector3[]) {
  const lengths = [0];
  for (let i = 1; i < points.length; i++)
    lengths.push(lengths[i - 1] + points[i].distanceTo(points[i - 1]));
  const size = lengths[lengths.length - 1];
  function at(t: number) {
    const d = MathUtils.clamp(t, 0, 1) * size;
    let lo = 0,
      hi = points.length - 1;
    while (hi - lo > 1) {
      const mid = (hi + lo) >> 1;
      if (lengths[mid] < d) lo = mid;
      else hi = mid;
    }
    return points[lo]
      .clone()
      .lerp(points[hi], (d - lengths[lo]) / (lengths[hi] - lengths[lo] || 1));
  }
  return { lengths, size, at };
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
    lastTarget = 0,
    lastGrade = 0,
    valid = false;
  return {
    reset() {
      valid = false;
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
        heading = yaw - limit(da * (1 - w), -0.16, 0.16);
        elevation = mix(
          elevation,
          grade,
          1 - Math.exp(-dt / 168 - delta / 6.35),
        );
      } else if (
        Math.abs(wrap(yaw - lastTarget)) > 1e-7 ||
        Math.abs(grade - lastGrade) > 1e-7
      ) {
        // Moving the camera above a paused trip must not replay the last bend.
        // When the target is unchanged preserve exactly the paused image.
        heading = yaw;
        elevation = grade;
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
        reduced || !(yaw || tilt) ? 0 : 260 + 135 * Math.hypot(savedYaw, tilt);
    },
    cancel() {
      duration = 0;
    },
    get active() {
      return elapsed < duration;
    },
    step(ms: number) {
      elapsed = Math.min(duration, elapsed + limit(ms, 0, 80));
      const factor = duration
        ? 1 - MathUtils.smootherstep(elapsed / duration, 0, 1)
        : 0;
      return { yaw: savedYaw * factor, tilt: savedTilt * factor };
    },
  };
}
