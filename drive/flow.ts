import { MathUtils, Vector3 } from "three";
import { allowOncoming, laneOffset, UNPAVED } from "./street-profile.ts";

export type LaneSamples = {
  at: (t: number) => Vector3;
  length: number;
  widthAt: (m: number) => number;
  tagsAt: (m: number) => number;
  deck: (t: number) => number;
};
type LaneDirection = 1 | -1;
const scale = 69;
// Coarse variation between routes. Never persisted or sent to a server.
export function routeStyle(p: Pick<Vector3, "x" | "z">) {
  const hash =
    Math.imul(Math.floor(p.x * 8), 0x1b873593) ^
    Math.imul(Math.floor(p.z * 8), 0x85ebca6b);
  return ((hash >>> 12) ^ hash) & 4095;
}
const unit = (m: number, len: number) => MathUtils.clamp(m / len, 0, 1);
const clamp = MathUtils.clamp;

export type TrafficEntry = {
  id: number;
  index: number;
  station: number;
  direction: LaneDirection;
  speed: number;
  distance: number;
};
const cruise = (d: LaneDirection) => (d < 0 ? 7.38 : 6.62);
const period = (d: LaneDirection) => (d < 0 ? 84 : 122);
const phaseAtStart = (id: number) => id * 6.27 + id * 0.877;
const wave = 4.3;
const origin = (i: number, d: LaneDirection, style: number) =>
  i * period(d) +
  (d < 0 ? 26 : 43) +
  13 * Math.sin(i * 3.781 + d + style * 0.187);

// Opposing cars on the same lane have the same cruise speed. Bound both
// sine terms at their worst simultaneous excursion so even an unseen car
// behind the one slowing down still has enough room.
export function oncomingGap(id: number, style: number) {
  const i = id / 2;
  const initial = origin(i + 1, -1, style) - origin(i, -1, style);
  const offset = Math.sin(phaseAtStart(id + 2)) - Math.sin(phaseAtStart(id));
  return initial + wave * (offset - 2);
}

function motion(id: number, nominal: number, seconds: number) {
  const omega = 0.19 + Math.sin(id * 0.393) * 0.038;
  const phase = phaseAtStart(id);
  const angle = phase + omega * seconds;
  const distance = seconds * nominal + wave * (Math.sin(angle) - Math.sin(phase));
  const speed = nominal + wave * omega * Math.cos(angle);
  return { distance, speed };
}

// Invert the same monotone odometer used for wheel spin. A moving target
// starts at station at time zero. Subtract its pace to find the meeting time.
export function trafficArrival(car: TrafficEntry, station: number, pace = 0) {
  const goal = car.distance + car.direction * (station - car.station);
  const nominal = cruise(car.direction) - car.direction * pace;
  let t = goal / nominal;
  for (let i = 0; i < 4; i++) {
    const { distance, speed } = motion(car.id, nominal, t);
    t += (goal - distance) / speed;
  }
  return t;
}

// Station is in metres. A traveller's own pace is not traffic speed. Keep
// identities stable as the camera moves, scrubs, goes overhead or waits.
export function trafficFlow(
  cursor: number,
  seconds: number,
  walk: boolean,
  style = 0,
) {
  const entries: TrafficEntry[] = [];
  for (const direction of (walk ? [-1, 1] : [-1]) as LaneDirection[]) {
    const opposing = direction < 0;
    const nominal = cruise(direction);
    const around = (cursor - direction * seconds * nominal) / period(direction);
    for (let i = Math.floor(around) - 2; i <= Math.floor(around) + 3; i++) {
      const id = i * 2 + (opposing ? 0 : 1);
      const initial = origin(i, direction, style);
      const { distance, speed } = motion(id, nominal, seconds);
      const station = initial + direction * distance;
      if (station < cursor - 93 || station > cursor + 158) continue;
      const index = Math.floor(
        MathUtils.euclideanModulo(
          Math.sin(id * 738.53 + 113.909 + style * 0.753) * 1234,
          4096,
        ),
      );
      entries.push({ id, index, station, direction, speed, distance });
    }
  }
  return entries;
}

// Sample a fixed grid in route metres, independent of frame rate and the
// direction of travel. A cubic B-spline through lane samples has continuous
// velocity and curvature even when a route vertex is a sharp corner.
const spacing = 2.9;
type Knot = { point: Vector3; offset: number; width: number };

function arc(points: Vector3[], t: number) {
  // Symmetric five-point smoothing spreads a turn over several wheelbases.
  // Combine before interpolation so a moving stencil never crosses a kink.
  const control = (j: number) =>
    points[j + 2]
      .clone()
      .multiplyScalar(22)
      .addScaledVector(points[j + 1], 16)
      .addScaledVector(points[j + 3], 16)
      .addScaledVector(points[j], 5)
      .addScaledVector(points[j + 4], 5)
      .multiplyScalar(1 / 64);
  const a = control(0), b = control(1), c = control(2), e = control(3);
  const u = 1 - t;
  const point = a
    .clone()
    .multiplyScalar(u ** 3 / 6)
    .addScaledVector(b, (4 - 6 * t * t + 3 * t ** 3) / 6)
    .addScaledVector(c, (4 - 6 * u * u + 3 * u ** 3) / 6)
    .addScaledVector(e, t ** 3 / 6);
  // Differences first, to keep derivatives accurate far from the origin.
  const r = e.sub(c), q = c.sub(b), p = b.sub(a);
  const velocity = p
    .clone()
    .multiplyScalar(0.5 * u * u)
    .addScaledVector(q, 0.5 + t * u)
    .addScaledVector(r, 0.5 * t * t);
  const change = r.sub(q).multiplyScalar(t).addScaledVector(q.sub(p), u);
  return { point, velocity, change };
}

function laneArc(route: LaneSamples, station: number, d: LaneDirection) {
  const { at, length, widthAt, tagsAt } = route;
  const u = station / spacing, i = Math.floor(u);
  const knots: Knot[] = [];
  // The middle pair brackets the car. Never look through a footpath,
  // a one-way segment or an endpoint to obtain a distant lane tangent.
  function sample(j: number) {
    const m = (i + j - 7) * spacing;
    if (m < 0 || m > length) return;
    const width = widthAt(m), tags = tagsAt(m);
    if (!Number.isFinite(width) || !allowOncoming(width, tags) || tags & UNPAVED)
      return;
    const offset = Math.min(width * 0.5 - 1.03, Math.max(1.17, laneOffset(width, tags)));
    return { point: at(m / length).setY(0).multiplyScalar(scale), offset, width };
  }
  const left = sample(7), right = sample(8);
  if (!left || !right) return;
  knots[7] = left;
  knots[8] = right;
  for (const side of [-1, 1]) {
    let extend = false;
    for (let k = 1; k <= 7; k++) {
      const j = (side < 0 ? 7 : 8) + side * k;
      const entry = extend ? undefined : sample(j);
      if (entry) {
        knots[j] = entry;
        continue;
      }
      extend = true;
      const last = knots[j - side];
      knots[j] = {
        ...last,
        point: last.point.clone().multiplyScalar(2).sub(knots[j - 2 * side].point),
      };
    }
  }
  const line: Vector3[] = [], lane: Vector3[] = [];
  for (let j = 4; j < 12; j++) {
    const { point, offset, width } = knots[j];
    const a = knots[j - 4].point, b = knots[j + 4].point;
    const direction = b.clone().sub(a).normalize();
    const incoming = point.clone().sub(a).normalize();
    const outgoing = b.clone().sub(point).normalize();
    const bend = d * (incoming.z * outgoing.x - incoming.x * outgoing.z);
    // Rounding the centreline cuts inside the bend. Give the outer lane
    // room to swing wide and keep the inner rear tyre away from the kerb.
    const apron = Math.min(width, knots[j - 4].width, knots[j + 4].width);
    const relief = bend < 0
      ? 1.4 - 0.25 * Math.max(0, 6 - width)
      : -0.1 - 0.42 * Math.max(0, 6 - apron);
    const shift = d * (offset + relief * bend ** 4);
    line.push(point);
    lane.push(new Vector3(point.x + direction.z * shift, 0, point.z - direction.x * shift));
  }
  return { road: arc(line, u - i), path: arc(lane, u - i) };
}

// Construct a short wheelbase on the actual road deck, along its offset
// curve. Three's model points down -Z. Pitch therefore follows the rise
// from the rear axle to the front, even for oncoming vehicles.
export function vehiclePose(
  route: LaneSamples,
  station: number,
  d: LaneDirection,
  base: number,
) {
  const { length, widthAt, tagsAt, deck } = route;
  if (station < 3.1 || station > length - 3.1) return;
  let lane = 0,
    room = Infinity;
  for (const shift of [-2.9, -1.42, 0, 1.42, 2.9]) {
    const width = widthAt(station + shift),
      tags = tagsAt(station + shift);
    if (!allowOncoming(width, tags) || tags & UNPAVED) return;
    if (!Number.isFinite(width)) return;
    lane +=
      Math.max(1.17, laneOffset(width, tags)) *
      (shift === 0 ? 4 : Math.abs(shift) < 2 ? 2 : 1);
    room = Math.min(room, width * 0.5 - 1.03);
  }
  lane = d * Math.min(room, lane / 10);
  const front = deck(unit(station + d * base * 0.5, length));
  const rear = deck(unit(station - d * base * 0.5, length));
  const rise = (front - rear) * scale;
  if (Math.abs(rise) > base * 0.38) return;
  const curves = laneArc(route, station, d);
  if (!curves) return;
  const { road, path } = curves;
  const v = road.velocity, a = road.change, speed = v.length();
  // An actual reversal has no usable through tangent.
  if (speed < spacing * 0.3 || path.velocity.dot(v) < speed * spacing * 0.2)
    return;
  const curvature = d * (v.z * a.x - v.x * a.z) / speed ** 3;
  const steering = clamp(Math.atan(base * curvature), -0.48, 0.48);
  // The centre travels between the rear heading and the steered front
  // wheels. Bound the lag at full lock to avoid swinging the rear out.
  const tangent = Math.atan2(-d * path.velocity.x, -d * path.velocity.z);
  const yaw = tangent - (0.4 * steering) / (1 + 18 * steering * steering);
  return {
    x: path.point.x / scale,
    y: (front + rear) * 0.5 + 0.00016,
    z: path.point.z / scale,
    yaw,
    pitch: Math.atan2(rise, base),
    steering,
    lane,
  };
}
