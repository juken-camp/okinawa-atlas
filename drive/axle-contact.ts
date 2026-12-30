import {
  MathUtils,
  type BufferAttribute,
  type BufferGeometry,
  type InterleavedBufferAttribute,
} from "three";
import { vehiclePose, type LaneSamples } from "./flow.ts";

type Pose = NonNullable<ReturnType<typeof vehiclePose>>;
type Strip = {
  position: BufferAttribute | InterleavedBufferAttribute;
  index: BufferAttribute;
  step: number;
  cells: number;
};
const { smoothstep: fade, clamp } = MathUtils;
const metres = 69;
const interval = 0.75;

// Half track and local Z of the axles in the three fitted vehicle models.
const axles: Record<number, readonly [number, number, number]> = {
  2.3: [0.669, -1.148, 1.152],
  2.54: [0.748, -1.296, 1.248],
  2.64: [0.799, -1.331, 1.311],
};

// The public strip has two vertices per station and six indices between
// adjacent pairs. Interpolate the actual triangles, in either winding.
// The nominal station and the XZ footprint are in metres.
function tyre(
  { position, index, step, cells }: Strip,
  x: number,
  z: number,
  nominal: number,
  width: number,
  target: number,
) {
  let found: number | undefined;
  const begin = Math.max(0, Math.floor((nominal - 3) / step));
  const end = Math.min(cells, Math.ceil((nominal + 3) / step));
  for (let cell = begin; cell < end; cell++) {
    const start = cell * 2;
    for (let i = 6 * cell; i < 6 * cell + 6; i += 3) {
      const j = index.getX(i),
        k = index.getX(i + 1),
        l = index.getX(i + 2);
      if (Math.min(j, k, l) < start || Math.max(j, k, l) > start + 3) return 0;
      const ax = position.getX(j) * metres,
        az = position.getZ(j) * metres;
      const bx = position.getX(k) * metres - ax,
        bz = position.getZ(k) * metres - az;
      const cx = position.getX(l) * metres - ax,
        cz = position.getZ(l) * metres - az;
      const area = bx * cz - bz * cx;
      if (Math.abs(area) < 0.05) continue;
      const b = ((x - ax) * cz - (z - az) * cx) / area;
      const c = (bx * (z - az) - bz * (x - ax)) / area;
      const a = 1 - b - c;
      if (Math.min(a, b, c) < -1e-7) continue;
      const at = (u: number, v: number, w: number) => a * u + b * v + c * w;
      const span =
        metres *
        Math.hypot(
          position.getX(start + 1) - position.getX(start),
          position.getZ(start + 1) - position.getZ(start),
        );
      if (!(span > 4 && span < 32)) return 0;
      const side = span * Math.abs(at(j % 2, k % 2, l % 2) - 0.5);
      const shift = Math.abs(step * at(j >> 1, k >> 1, l >> 1) - nominal);
      if (side >= width || shift >= 3) continue;
      const y = at(position.getY(j), position.getY(k), position.getY(l));
      const change = (y - target) * metres;
      if (!(Math.abs(change) < 0.12)) return 0;
      // Ignore distant surfaces and fade towards the road edge. If two
      // local triangles disagree about the height, keep the old support.
      const dy =
        clamp(change, -0.038, 0.038) *
        fade(width - side, 0, 0.4) *
        (1 - fade(shift, 2, 3));
      if (found !== undefined && Math.abs(found - dy) > 0.001) return 0;
      found = dy;
    }
  }
  return found ?? 0;
}

// The smoothed path cuts across bends. The deck directly below each axle
// can be a different height from the centreline at its nominal station.
// Leave the travel path, admission test and wheel odometer untouched.
export function supportedPose(
  road: LaneSamples,
  station: number,
  direction: 1 | -1,
  base: number,
  pose: Pose,
  surface?: BufferGeometry,
) {
  const turn = fade(Math.abs(pose.steering), 0.08, 0.2);
  if (!turn || !surface || !axles[base]) return pose;
  const position = surface.getAttribute("position");
  const index = surface.getIndex();
  if (!position || position.itemSize !== 3 || !index || index.itemSize !== 1)
    return pose;
  const cells = position.count / 2 - 1;
  const step = road.length / cells;
  if (
    !Number.isInteger(cells) ||
    !(step >= 0.5 && step <= 2.5) ||
    index.count !== 6 * cells
  )
    return pose;

  const strip = { position, index, step, cells };
  const [track, front, rear] = axles[base];
  function sample(m: number) {
    const p = vehiclePose(road, m, direction, base);
    if (!p) return [0, 0];
    // Only use a level cross-section aligned with this route's deck.
    const row = Math.round(m / step);
    const height = road.deck(row / cells);
    if (!(
      Math.abs(position.getY(2 * row) - height) * metres < 0.01 &&
      Math.abs(position.getY(2 * row + 1) - height) * metres < 0.01
    ))
      return [0, 0];
    const dx = Math.sin(p.yaw),
      dz = Math.cos(p.yaw),
      tilt = Math.cos(p.pitch);
    const width = Math.min(3.7, road.widthAt(m) / 2);
    const axle = (offset: number) => {
      const nominal = m - direction * offset;
      const x = p.x * metres + dx * offset * tilt;
      const z = p.z * metres + dz * offset * tilt;
      const target = road.deck(
        (m - (direction * Math.sign(offset) * base) / 2) / road.length,
      );
      const left = tyre(
        strip,
        x + dz * track,
        z - dx * track,
        nominal,
        width,
        target,
      );
      const right = tyre(
        strip,
        x - dz * track,
        z + dx * track,
        nominal,
        width,
        target,
      );
      // Only correct the height shared by both tyres of a rigid axle.
      if (left * right <= 0) return 0;
      const magnitude = Math.min(Math.abs(left), Math.abs(right));
      return Math.sign(left) * magnitude * fade(magnitude, 0.003, 0.009);
    };
    return [axle(front), axle(rear)];
  }

  // A fold can hide a second deck immediately beyond a wheel. Only
  // trust corrections shared by consecutive samples. Blend between
  // their midpoints in route metres, including on pause and reverse seek.
  const s = station / interval,
    i = Math.round(s);
  const t = fade(s - i, -0.5, 0.5);
  const a = sample((i - 1) * interval);
  const b = sample(i * interval);
  const c = sample((i + 1) * interval);
  const common = (u: number, v: number) =>
    u * v > 0 ? Math.sign(u) * Math.min(Math.abs(u), Math.abs(v)) : 0;
  const support = (j: number) =>
    MathUtils.lerp(common(a[j], b[j]), common(b[j], c[j]), t);
  const f = support(0),
    r = support(1);
  const lift = (f + r) * 0.5,
    slope = (f - r) / base;
  if (!(lift || slope)) return pose;
  return {
    ...pose,
    y: pose.y + (turn * lift) / metres,
    pitch: Math.atan(Math.tan(pose.pitch) + turn * slope),
  };
}
