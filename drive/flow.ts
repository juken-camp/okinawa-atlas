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

// Station is in metres. A traveller's own pace is not traffic speed. Keep
// identities stable as the camera moves, scrubs, goes overhead or waits.
export function trafficFlow(
  cursor: number,
  seconds: number,
  walk: boolean,
  style = 0,
) {
  const entries: {
    id: number;
    index: number;
    station: number;
    direction: LaneDirection;
    speed: number;
    distance: number;
  }[] = [];
  for (const direction of (walk ? [-1, 1] : [-1]) as LaneDirection[]) {
    const opposing = direction < 0,
      period = opposing ? 84 : 122;
    const nominal = opposing ? 7.38 : 6.62;
    const around = (cursor - direction * seconds * nominal) / period;
    for (let i = Math.floor(around) - 2; i <= Math.floor(around) + 3; i++) {
      const id = i * 2 + (opposing ? 0 : 1);
      const initial =
        i * period +
        (opposing ? 26 : 43) +
        13 * Math.sin(i * 3.781 + direction + style * 0.187);
      const omega = 0.19 + Math.sin(id * 0.393) * 0.038;
      const phase = id * 6.27 + id * 0.877;
      const angle = phase + omega * seconds;
      const distance =
        seconds * nominal + 4.3 * (Math.sin(angle) - Math.sin(phase));
      const station = initial + direction * distance;
      if (station < cursor - 93 || station > cursor + 158) continue;
      const speed = nominal + 4.3 * omega * Math.cos(angle);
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

// Construct a short wheelbase on the actual road deck, along its offset
// curve. Three's model points down -Z. Pitch therefore follows the rise
// from the rear axle to the front, even for oncoming vehicles.
export function vehiclePose(
  route: LaneSamples,
  station: number,
  d: LaneDirection,
  base: number,
) {
  const { at, length, widthAt, tagsAt, deck } = route;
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
  function axle(offset: number) {
    const m = station + d * offset,
      t = unit(m, length);
    const heading = at(unit(m + 1.55, length))
      .sub(at(unit(m - 1.55, length)))
      .setY(0)
      .normalize();
    const centre = at(t);
    centre.x += (heading.z * lane) / scale;
    centre.z -= (heading.x * lane) / scale;
    centre.y = deck(t);
    return { heading, centre };
  }
  const front = axle(base / 2),
    rear = axle(-base / 2);
  const { centre: a, heading: p } = rear,
    { centre: b, heading: q } = front;
  const dx = b.x - a.x,
    dz = b.z - a.z,
    span = Math.hypot(dx, dz);
  if (
    span * scale < base * 0.51 ||
    p.dot(q) < 0.45 ||
    Math.abs(b.y - a.y) > span * 0.38
  )
    return;
  const yaw = Math.atan2(-dx, -dz);
  const pitch = Math.atan2(b.y - a.y, span);
  const steering = clamp(
    Math.atan2(p.z * q.x - p.x * q.z, p.dot(q)),
    -0.48,
    0.48,
  );
  return {
    x: (a.x + b.x) * 0.5,
    y: (a.y + b.y) * 0.5 + 0.00016,
    z: (a.z + b.z) * 0.5,
    yaw,
    pitch,
    steering,
    lane,
  };
}
