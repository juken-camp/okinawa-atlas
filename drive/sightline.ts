import type { BufferGeometry } from "three";
import { laneReach } from "./journey-camera.ts";
import { corridor } from "./clearance.ts";

type Plan = { x: number; z: number };
type Footprint = {
  ring: number[];
  x0: number;
  x1: number;
  z0: number;
  z1: number;
};
type Section = {
  x: number;
  z: number;
  nx: number;
  nz: number;
  root: number;
  width: number;
  offset: number;
};

function rectangle(row: number[], u: number, v: number) {
  let x0 = Infinity,
    x1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity;
  const ring: number[] = [];
  for (let i = 1; i < row.length; i += 2) {
    const x = (u + row[i] / 128) * 69,
      z = (v + row[i + 1] / 128) * 69;
    ring.push(x, z);
    x0 = Math.min(x, x0);
    x1 = Math.max(x, x1);
    z0 = Math.min(z, z0);
    z1 = Math.max(z, z1);
  }
  return { ring, x0, x1, z0, z1 };
}

function distanceSquared(x: number, z: number, u: number, v: number) {
  const t = Math.min(1, Math.max(0, (x * u + z * v) / (u * u + v * v || 1)));
  return (x - t * u) ** 2 + (z - t * v) ** 2;
}

// Test the *continuous* centre or eye segment with a round buffer, including
// concave wings, a segment wholly indoors, and a corner between stations.
function touches(
  p: Footprint,
  x: number,
  z: number,
  bx: number,
  bz: number,
  r: number,
) {
  const loX = Math.min(x, bx) - r,
    hiX = Math.max(x, bx) + r;
  const loZ = Math.min(z, bz) - r,
    hiZ = Math.max(z, bz) + r;
  if (loX > p.x1 || loZ > p.z1 || hiX < p.x0 || hiZ < p.z0) return false;
  const rr = r * r,
    u = bx - x,
    v = bz - z,
    q = p.ring;
  let inside = false;
  for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2) {
    const a = q[j],
      c = q[j + 1],
      d = q[i],
      e = q[i + 1];
    const dx = d - a,
      dz = e - c,
      ax = x - a,
      az = z - c;
    if (c > z !== e > z && ax < (az * dx) / dz) inside = !inside;
    if (
      Math.min(a, d) > hiX ||
      Math.max(a, d) < loX ||
      Math.min(c, e) > hiZ ||
      Math.max(c, e) < loZ
    )
      continue;
    const det = u * dz - v * dx;
    if (det !== 0) {
      const t = (az * dx - ax * dz) / det,
        s = (u * az - v * ax) / det;
      if (t >= 0 && t <= 1 && s >= 0 && s <= 1) return true;
    }
    if (
      distanceSquared(ax, az, dx, dz) < rr ||
      distanceSquared(bx - a, bz - c, dx, dz) < rr ||
      distanceSquared(-ax, -az, u, v) < rr ||
      distanceSquared(d - x, e - z, u, v) < rr
    )
      return true;
  }
  return inside;
}

const cell = 12;
const reach = 12;
// The path and the buildings are sampled independently. Give the outer
// edge of a nominal carriageway half a local coordinate unit of tolerance
// (27 cm at this projection). This never relaxes the eye test below.
const quantization = 69 / 256;

const bin = (i: number, j: number) => i * 1048576 + j;
// Width and offset are owned by the road renderer. This consumer is
// read-only. One pair per station, metres, positive offset to travel left.
// Keep a fixed broad phase and sample the current attributes only where
// buildings might actually touch the street or the observer.
export function sightline(
  at: (t: number) => Plan,
  length: number,
  walking: boolean,
  g: BufferGeometry,
  knots?: readonly number[],
) {
  const widths = g.getAttribute("roadWidth"),
    offsets = g.getAttribute("offsetM");
  if (
    !widths ||
    !offsets ||
    widths.count < 4 ||
    widths.count % 2 ||
    offsets.count !== widths.count ||
    !Number.isFinite(length) ||
    length <= 0
  ) {
    return corridor(
      at,
      Math.max(0.001, Number.isFinite(length) ? length : 0),
      walking ? 5.85 / 69 : undefined,
    );
  }
  // Split at each road sample, actual corner, and the instants when either
  // endpoint of the camera tangent reaches a corner. Then both centre and
  // *unnormalized* eye direction are linear between any two consecutive
  // stations. A uniform grid alone can miss the outside of a tight bend.
  const spans = widths.count / 2 - 1;
  const size = knots?.[knots.length - 1];
  const side = laneReach / length;
  const count =
    spans * Math.max(1, Math.ceil(length / ((size ? 1.6 : 0.28) * spans)));
  const times = new Float64Array(count + 1 + (knots?.length ?? 0) * 3);
  for (let i = 0; i <= count; i++) times[i] = i / count;
  let n = count;
  if (knots && size && Number.isFinite(size)) {
    for (const d of knots) {
      const t = d / size;
      if (t > 0 && t < 1) times[++n] = t;
      if (t > side && t <= 1) times[++n] = t - side;
      if (t >= 0 && t < 1 - side) times[++n] = t + side;
    }
    times.subarray(0, n + 1).sort();
    let w = 0;
    for (let i = 1; i <= n; i++)
      if (times[i] !== times[w]) times[++w] = times[i];
    n = w;
  }
  const points = new Float64Array((n + 1) * 2);
  const grid = new Map<number, number[]>();
  let maxStep = 0;
  for (let i = 0; i <= n; i++) {
    const q = at(times[i]),
      x = q.x * 69,
      z = q.z * 69;
    points[i * 2] = x;
    points[i * 2 + 1] = z;
    if (i > 0)
      maxStep = Math.max(
        maxStep,
        Math.hypot(x - points[2 * i - 2], z - points[2 * i - 1]),
      );
    if (i === n) break;
    const key = bin(Math.floor(x / cell), Math.floor(z / cell));
    const bucket = grid.get(key);
    if (bucket) bucket.push(i);
    else grid.set(key, [i]);
  }
  // The current terrain producer updates a bounded set of stations on
  // late data, map-cell changes or seeks, never once per animation tick.
  const sections = new Map<number, Section>();
  const version = (a: typeof widths) =>
    "data" in a ? a.data.version : a.version;
  let epoch = 0,
    w = version(widths),
    o = version(offsets);
  function update() {
    const vw = version(widths),
      vo = version(offsets);
    if (vw !== w || vo !== o) {
      w = vw;
      o = vo;
      // The producer can upload the same corridor again or work on new
      // stations far from our shells. Neither requires a full mesh scan.
      // Keep the working set bounded on long drives.
      if (sections.size > 3600) {
        sections.clear();
        epoch++;
      } else {
        let changed = false;
        for (const [i, row] of sections) {
          const width = sample(widths, i),
            offset = sample(offsets, i);
          if (row.width !== width || row.offset !== offset) {
            changed = true;
            row.width = width;
            row.offset = offset;
          }
        }
        if (changed) epoch++;
      }
    }
    return epoch;
  }
  function sample(attr: typeof widths, i: number) {
    const d = times[i] * spans,
      j = Math.floor(d) * 2,
      k = Math.min(j + 2, spans * 2),
      f = d % 1;
    return attr.getX(j) * (1 - f) + attr.getX(k) * f;
  }
  function station(i: number): Section {
    let row = sections.get(i);
    if (!row) {
      const a = at(Math.max(0, times[i] - side)),
        b = at(Math.min(1, times[i] + side));
      const x = b.x - a.x,
        z = b.z - a.z;
      const d = Math.hypot(x, z);
      row = {
        x: points[2 * i],
        z: points[2 * i + 1],
        nx: d > 1e-7 ? z / d : 0,
        nz: d > 1e-7 ? -x / d : 0,
        root: Math.sqrt(d),
        width: sample(widths, i),
        offset: sample(offsets, i),
      };
      sections.set(i, row);
    }
    return row;
  }
  // Local blocks have hundreds of parcels. Only the small subset near
  // a segment could ever need retesting, even when lane assignments change.
  type Parcel = {
    u: number;
    v: number;
    near?: Footprint;
    answer: boolean;
    rev: number;
  };
  const bounds = new WeakMap<number[], Parcel>();
  function blocked(row: number[], u: number, v: number) {
    update();
    const old = bounds.get(row);
    if (old && old.u === u && old.v === v) {
      if (old.rev !== epoch && old.near) {
        old.answer = test(old.near, old);
        old.rev = epoch;
      }
      return old.answer;
    }
    const p = rectangle(row, u, v);
    const b: Parcel = { u, v, rev: epoch, answer: false };
    bounds.set(row, b);
    b.answer = test(p, b);
    return b.answer;
  }
  function test(p: Footprint, parcel: Parcel) {
    const r = reach + maxStep;
    for (
      let i = Math.floor((p.x0 - r) / cell);
      i <= Math.floor((p.x1 + r) / cell);
      i++
    ) {
      for (
        let j = Math.floor((p.z0 - r) / cell);
        j <= Math.floor((p.z1 + r) / cell);
        j++
      ) {
        const nearby = grid.get(bin(i, j));
        if (!nearby) continue;
        for (const k of nearby) {
          const x = points[k * 2],
            z = points[k * 2 + 1];
          if (x < p.x0 - r || z < p.z0 - r || x > p.x1 + r || z > p.z1 + r)
            continue;
          parcel.near = p;
          const a = station(k),
            b = station(k + 1);
          const width = Math.max(a.width, b.width);
          const offset = Math.max(Math.abs(a.offset), Math.abs(b.offset));
          if (
            !Number.isFinite(width + offset) ||
            width <= 0 ||
            width > 20 ||
            offset > 10
          ) {
            if (touches(p, a.x, a.z, b.x, b.z, walking ? 5.85 : 2.622))
              return true;
            continue;
          }
          // Allow the longest optional gallery (79 cm), the near plane
          // (14 cm plus the horizontal field of view), sway and rounding.
          // A rise to an aerial view must also clear the upper storeys.
          const clearance = walking ? 1.2 : 1.16;
          const road = Math.max(0.93, width / 2 - quantization);
          if (touches(p, a.x, a.z, b.x, b.z, road)) return true;
          if (offset + clearance <= road) continue;
          // If a path doubles back, protect the swept arc in every
          // direction. A zero tangent falls back to the look-ahead angle.
          const cosine = a.nx * b.nx + a.nz * b.nz;
          if (cosine < 0.79) {
            if (touches(p, a.x, a.z, b.x, b.z, offset + clearance)) return true;
            continue;
          }
          // Bound the bow of the offset path, the change in interpolation
          // caused by normalizing two different-length tangents, and the
          // cross term of changing both heading and lane position.
          let bend = 0;
          if (cosine < 1) {
            const chord = Math.sqrt(2 * (1 - cosine));
            const shift = Math.abs(a.root - b.root) / (a.root + b.root);
            bend =
              offset * (1 - Math.sqrt((1 + cosine) / 2) + shift * chord) +
              Math.abs(a.offset - b.offset) * 0.25 * chord;
          }
          if (
            touches(
              p,
              a.x + a.nx * a.offset,
              a.z + a.nz * a.offset,
              b.x + b.nx * b.offset,
              b.z + b.nz * b.offset,
              clearance + bend,
            )
          )
            return true;
        }
      }
    }
    return false;
  }
  return Object.assign(blocked, { update });
}
