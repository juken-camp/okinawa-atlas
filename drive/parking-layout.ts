// OSM surface lots are stored in frontage with 69/128 m ticks. Bind by
// signed outline rather than by file order so a stale tile cannot inherit
// an unrelated lot's plan. All offsets are local to the first vertex.
const tick = 69 / 128;
const width = 2.5,
  depth = 4.9;

export type Bay = {
  x: number;
  z: number;
  yaw: number;
  seed: number;
  compact?: boolean;
};
// Positions in the immediately preceding neighbourhood only. Do not let a
// 42 m tile refresh shuffle parked cars in front of a pedestrian. A new route,
// a long seek or a change of model budget starts a fresh selection.
export type ParkFrame = {
  x: number;
  z: number;
  limit: number;
  slots: Set<number>;
  approach?: { x: number; z: number };
};
export function chooseCars(
  bays: Bay[],
  ox: number,
  oz: number,
  near: number,
  far: number,
  accept: (bay: Bay, background: boolean) => boolean,
  previous?: ParkFrame,
) {
  const limit = near + far;
  const active =
    previous &&
    previous.limit === limit &&
    previous.slots.size >= near &&
    (ox - previous.x) ** 2 + (oz - previous.z) ** 2 < 70 ** 2
      ? previous
      : undefined;
  const d = (p: Bay) => (p.x - ox) ** 2 + (p.z - oz) ** 2;
  const old = (p: Bay) => !!active?.slots.has(p.seed);
  // Several independent assets may finish without the camera moving.
  // Keep the point of approach through these stationary redraws, without
  // retaining any route history or previous sets of coordinates.
  const approach =
    active &&
    (active.x === ox && active.z === oz
      ? active.approach
      : { x: active.x, z: active.z });
  const close = (p: Bay, centre?: { x: number; z: number }) =>
    !!centre && (p.x - centre.x) ** 2 + (p.z - centre.z) ** 2 < 38 ** 2;
  const hidden = (p: Bay) =>
    !old(p) && (close(p, active) || close(p, approach));
  const slots = new Set<number>();
  const nearby = bays.filter((p) => d(p) < 74 ** 2 && !hidden(p));
  const nearest = (p: Bay) => d(p) * (old(p) ? 0.48 : 1);
  for (const bay of nearby.sort((a, b) => nearest(a) - nearest(b))) {
    if (slots.size >= near) break;
    if (d(bay) <= 65 ** 2 && accept(bay, false)) slots.add(bay.seed);
  }
  let distant = 0;
  if (far) {
    // Stable tie breaker spreads cars through the back rows.
    const rank = (p: Bay) =>
      (p.seed >>> 8) + d(p) * 1710 - (old(p) && d(p) < 48 ** 2 ? 24000000 : 0);
    const spread = nearby.filter(
      (p) => !slots.has(p.seed) && d(p) > (old(p) ? 11 : 18) ** 2,
    );
    let attempts = 0;
    for (const bay of spread.sort((a, b) => rank(a) - rank(b))) {
      if (distant >= far || attempts++ >= far * 6) break;
      if (accept(bay, true)) {
        slots.add(bay.seed);
        distant++;
      }
    }
  }
  return { distant, frame: { x: ox, z: oz, limit, slots, approach } };
}

export type LotPlant = {
  x: number;
  z: number;
  radius: number;
  tall: boolean;
  seed: number;
};
type Plan = {
  garden: LotPlant[];
  unpainted: boolean;
  mapped: number;
  guided: number;
  inferred: number;
  stripes: number[];
  bays: Bay[];
  stops: Bay[];
};
export type ParkingLookup = (ring: number[]) => Plan | undefined;

export function lotId(ring: number[]) {
  let id = 2166136261;
  for (const n of ring) id = Math.imul(id ^ Math.round(n / tick), 16777619);
  return id >>> 0;
}

function featureSeed(x: number, z: number) {
  return (
    (Math.imul(Math.round(x * 10), 73856093) ^
      Math.imul(Math.round(z * 10), 19349663)) >>>
    0
  );
}

export function readParking(buffer: ArrayBuffer): ParkingLookup {
  const view = new DataView(buffer);
  const fail = () => {
    throw Error("駐車区画の形式が正しくありません");
  };
  if (view.getUint32(0) !== 0x50414b32) fail();
  const size = view.getUint16(4, true);
  // Validate structure before use, expand rows only in visible districts.
  const index = new Map<number, number>();
  let p = 6;
  for (let i = 0; i < size; i++) {
    const id = view.getUint32(p, true);
    if (index.has(id)) fail();
    index.set(id, p + 4);
    const flags = view.getUint8(p + 4);
    const n = view.getUint16(p + 5, true);
    if (flags > 7 || (flags & 1 && n) || n > 1024) fail();
    p += 7;
    let estimated = 0;
    for (let j = 0; j < n; j++) {
      const type = view.getUint8(p);
      if (type === 4) {
        const r = view.getUint8(p + 5) & 127;
        if (r < 4 || r > 83) fail();
        p += 6;
        continue;
      }
      if (
        (type > 3 && type !== 5) ||
        type >= 2 !== Boolean(flags & 2) ||
        (type === 1 && !(flags & 4))
      )
        fail();
      if (type < 2) {
        const count = view.getUint8(p + 7);
        estimated += count;
        if (count < 2 || estimated > 96) fail();
      }
      p += type < 2 ? 8 : 17;
    }
  }
  if (p !== view.byteLength) fail();
  const cache = new WeakMap<number[], Plan>();
  return (ring) => {
    const saved = cache.get(ring);
    if (saved) return saved;
    const offset = index.get(lotId(ring));
    if (offset === undefined) return;
    const x0 = ring[0],
      z0 = ring[1];
    const result: Plan = {
      unpainted: !!(view.getUint8(offset) & 1),
      mapped: 0,
      guided: 0,
      inferred: 0,
      stripes: [],
      bays: [],
      stops: [],
      garden: [],
    };
    const n = view.getUint16(offset + 1, true);
    let i = offset + 3;
    function candidate(x: number, z: number, yaw: number, compact = false) {
      const seed = featureSeed(x, z);
      if (seed % 10 < 6)
        result.bays.push({
          x,
          z,
          yaw: yaw + (seed % 4 === 2 ? Math.PI : 0),
          seed,
          compact,
        });
    }
    for (let j = 0; j < n; j++) {
      const type = view.getUint8(i);
      if (type === 4) {
        const x = x0 + view.getInt16(i + 1, true) / 16,
          z = z0 + view.getInt16(i + 3, true) / 16;
        const code = view.getUint8(i + 5);
        result.garden.push({
          x,
          z,
          radius: (code & 127) / 32,
          tall: !!(code & 128),
          seed: featureSeed(x, z),
        });
        i += 6;
      } else if (type >= 2) {
        // Keep the recorded four corners, including oblique and oversize
        // bays. Only fit a car when the offline clearance check passed.
        const point = (k: number) => [
          x0 + (tick / 4) * view.getInt16(i + 1 + 4 * k, true),
          z0 + (tick / 4) * view.getInt16(i + 3 + 4 * k, true),
        ];
        const a = point(0),
          b = point(1),
          c = point(2),
          d = point(3);
        result.stripes.push(...a, ...b, ...b, ...c, ...c, ...d, ...d, ...a);
        result.mapped++;
        if (type === 2 || type === 5) {
          const centre = (k: number) => (a[k] + b[k] + c[k] + d[k]) * 0.25;
          const direction = (k: number) => d[k] - a[k] + c[k] - b[k];
          candidate(
            centre(0),
            centre(1),
            Math.atan2(direction(0), direction(1)),
            type === 5,
          );
        }
        i += 17;
      } else {
        const x = x0 + view.getInt16(i + 1, true) / 16,
          z = z0 + view.getInt16(i + 3, true) / 16;
        const angle = (view.getUint16(i + 5, true) * Math.PI) / 32768;
        const u = Math.cos(angle),
          v = Math.sin(angle);
        const count = view.getUint8(i + 7);
        const yaw = Math.atan2(v, -u);
        if (type === 1) result.guided += count;
        else result.inferred += count;
        // Inferred bays face the entrance. Shared dividers are painted once.
        const stop = featureSeed(x, z) % 5 !== 0;
        for (let k = 0; k <= count; k++) {
          const a = x + u * width * (k - 0.5),
            b = z + v * width * (k - 0.5);
          result.stripes.push(
            a + v * depth * 0.5,
            b - u * depth * 0.5,
            a - v * depth * 0.5,
            b + u * depth * 0.5,
          );
          if (k === count) break;
          const X = x + u * width * k,
            Z = z + v * width * k;
          candidate(X, Z, yaw);
          if (stop)
            result.stops.push({
              x: X + v * 1.69,
              z: Z - u * 1.69,
              yaw,
              seed: featureSeed(X, Z),
            });
        }
        i += 8;
      }
    }
    cache.set(ring, result);
    return result;
  };
}

// Optional geometry only. Do not send the driver position or delay entry.
export async function parkingPlans() {
  const r = await fetch("./street/parking.bin");
  if (!r.ok || !r.body) throw Error("駐車区画を取得できません");
  return readParking(
    await new Response(
      r.body.pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer(),
  );
}
// Decorative low concrete stops, only near inferred off-street bays. Both
// sections follow local grade and share the existing hardscape draw call.
type V = [number, number, number];
export function wheelStop(
  batch: { quad: (a: V, b: V, c: V, d: V, colour: number) => void },
  x: number,
  z: number,
  yaw: number,
  seed: number,
  ground: (x: number, z: number) => number,
) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const foot = (w: number) => ground(x + c * w, z - s * w);
  const a = foot(-1),
    b = foot(1),
    m = foot(0);
  if (
    !Number.isFinite(a + b + m) ||
    Math.abs(b - a) > 0.14 ||
    Math.abs((a + b) / 2 - m) > 0.024
  )
    return false;
  const point = (w: number, h: number, d: number): V => [
    x + c * w + s * d,
    m + h + (b - a) * w * 0.5,
    z - s * w + c * d,
  ];
  const concrete = [0xbab7ab, 0xafa99d, 0xc6c2b3, 0x959387][(seed >>> 11) % 4];
  for (const mid of [-0.7, 0.7]) {
    const flank = (w: number) => [
      point(w, -0.025, -0.094),
      point(w, 0.116, -0.047),
      point(w, 0.116, 0.05),
      point(w, -0.025, 0.085),
    ];
    const left = flank(mid - 0.275),
      right = flank(mid + 0.275);
    for (let i = 0; i < 3; i++)
      batch.quad(left[i], left[i + 1], right[i + 1], right[i], concrete);
    batch.quad(left[0], left[3], left[2], left[1], concrete);
    batch.quad(right[0], right[1], right[2], right[3], concrete);
    if (seed % 3 !== 0)
      batch.quad(
        point(mid - 0.071, 0.048, -0.074),
        point(mid - 0.071, 0.092, -0.059),
        point(mid + 0.071, 0.092, -0.059),
        point(mid + 0.071, 0.048, -0.074),
        0xe7b44e,
      );
  }
  return true;
}
