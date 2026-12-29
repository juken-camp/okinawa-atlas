import { Color, ShapeUtils, Vector2 } from "three";
import { capProfile, crown } from "./vessel.ts";
import type { Structure } from "./structure-use.ts";
import type { Finish } from "./roof-finish.ts";

type Point = {
  x: number;
  z: number;
  u: number;
  v: number;
  ground: number;
  station: number;
};
export type Sink = (
  x: number,
  y: number,
  z: number,
  c: Color,
  u: number,
  v: number,
  part: number,
  grade?: number,
) => void;

// The fractional slot in the integer service material identifier is
// otherwise unused. Recover it per vertex, before flat interpolation of
// the identifier, so slopes cost neither another buffer nor an attribute.
export function serviceID(part: number, grade = 0) {
  return part + clamp(grade, -60, 60) / 128;
}
const unit = 69;
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
function at(a: Point, b: Point, u: number): Point {
  const f = clamp((u - a.u) / (b.u - a.u), 0, 1);
  return {
    x: a.x + f * (b.x - a.x),
    z: a.z + f * (b.z - a.z),
    u,
    v: a.v + f * (b.v - a.v),
    ground: a.ground + f * (b.ground - a.ground),
    station: a.station + f * (b.station - a.station),
  };
}
function cut(p: Point[], u: number, above: boolean) {
  if (!p.length) return [];
  const out: Point[] = [];
  let a = p[p.length - 1];
  for (const b of p) {
    if ((a.u < u && b.u > u) || (a.u > u && b.u < u)) out.push(at(a, b, u));
    if (above ? b.u >= u : b.u <= u) out.push(b);
    a = b;
  }
  return out;
}
function tint(q: number) {
  const k = (i: number) => Math.min(255, ((q >> i) & 31) * 8);
  return new Color((k(10) << 16) | (k(5) << 8) | k(0));
}

// All facets and end walls share exactly the same cross sections. Use the
// registered perimeter, including concave or tapered parcels. No rectangle
// around a footprint is ever used as a new building.
export function workShell(
  use: Structure,
  shape: Vector2[],
  ground: number[],
  longestEdge: number,
  edge: number,
  seed: number,
  finish: Finish | undefined,
  put: Sink,
) {
  const { kind, height } = use;
  const film = kind === 1,
    tank = kind === 4,
    open = kind === 7,
    parking = kind === 8;
  const base = ground[0];
  // A level bearing ring on a sloping parcel. Anchor the paint above
  // the high side and leave more concrete visible on the low side.
  // Never move an edge or the roof to accommodate this inferred finish.
  const plinth = tank
    ? Math.min(height * 0.37, (Math.max(...ground) - base) * unit + 0.29)
    : 0;
  const origin = shape[longestEdge];
  const axis = shape[(longestEdge + 1) % shape.length]
    .clone()
    .sub(origin)
    .normalize();
  if (use.along) axis.set(-axis.y, axis.x);
  let lo = Infinity,
    hi = -Infinity,
    front = Infinity,
    rear = -Infinity;
  const points: Point[] = shape.map(({ x, y: z }, i) => {
    const dx = (x - origin.x) * unit,
      dz = (z - origin.y) * unit;
    const u = dz * axis.x - dx * axis.y,
      v = dx * axis.x + dz * axis.y;
    lo = Math.min(lo, u);
    hi = Math.max(hi, u);
    front = Math.min(front, v);
    rear = Math.max(rear, v);
    return { x, z, u, v, ground: ground[i], station: 0 };
  });
  const width = Math.max(0.01, hi - lo),
    depth = Math.max(0.01, rear - front);
  let positive = false,
    negative = false;
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length],
      c = points[(i + 2) % points.length];
    const cross = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x);
    if (cross > 1e-13) positive = true;
    if (cross < -1e-13) negative = true;
  }
  const convex = !(positive && negative);
  const straight =
    points.length === 4 &&
    convex &&
    points.every(
      (p) =>
        Math.min(hi - p.u, p.u - lo) < 0.09 * width &&
        Math.min(p.v - front, rear - p.v) < 0.09 * depth,
    );
  for (const q of points) {
    q.u -= lo;
    q.v -= front;
    if (straight) {
      q.u = q.u < 0.5 * width ? 0 : width;
      q.v = q.v < 0.5 * depth ? 0 : depth;
    }
  }
  const bays = film
    ? use.measuredBays || clamp(Math.round(width / 6.5), 1, 15)
    : 1;
  const span = width / bays;
  const flat =
    use.flat ||
    parking ||
    tank ||
    open ||
    (!film && (!straight || kind === 3 || kind === 6) && !use.pitched);
  const cap = tank ? capProfile(shape, height, use.flat) : undefined;
  const rise = flat
    ? 0
    : clamp(
        Math.min(height - 2.14, span * (film ? 0.206 : 0.098)),
        0,
        film ? 1.64 : 2.1,
      );
  const steps = !rise ? 1 : bays * (film ? 6 : 2);
  const skin = (t: number) => {
    if (!rise) return cap?.eave ?? height;
    const f = t * bays - Math.floor(t * bays);
    return height - rise * (film ? (2 * f - 1) ** 2 : Math.abs(2 * f - 1));
  };
  // Small variations in the measured cover are preserved. Blue grey wind
  // mesh, unshaded film and white solar screening have distinct finishes.
  const shell = film
    ? use.tint
      ? tint(use.tint)
      : new Color([0xc8cec6, 0xadbcbf, 0xb9c4b8, 0xc2c7c4][seed % 4])
    : new Color(
        finish && finish.paint >= 0
          ? finish.paint
          : tank
            ? 0xd8d9cf
            : [
                0xc4c9c6, 0x8ea6af, 0xadb2b3, 0xbfc2be, 0xb4c0be, 0xbdb2a5,
                0x929e9e,
              ][seed % 7],
      );
  const wall = film
    ? shell.clone().multiplyScalar(0.86)
    : new Color(
        finish && finish.wall >= 0
          ? finish.wall
          : tank
            ? [0xe6e3da, 0xd6d8d2, 0xe0e1d9, 0xd7d6cb][seed % 4]
            : [0xc0c1b8, 0xe2e2d9, 0xddd9cb, 0xc8d1d3, 0xaebfc1, 0xcdcbc4][
                (seed >>> 8) % 6
              ],
      );
  const parts = convex
    ? [points]
    : ShapeUtils.triangulateShape(shape.slice(), []).map((face) =>
        face.map((i) => points[i]),
      );
  const putRoof = (p: Point, h: number) => {
    put(
      p.x,
      base + h / unit,
      p.z,
      shell,
      film ? p.u / span : p.u,
      p.v,
      film ? -61 : tank || parking ? -69 : -64,
    );
  };
  const band = width / steps;
  const sections = Array.from({ length: steps + 1 }, (_, i) => skin(i / steps));
  const top = (u: number) => {
    const i = clamp(Math.floor(u / band), 0, steps - 1);
    return (
      sections[i] + (sections[i + 1] - sections[i]) * clamp(u / band - i, 0, 1)
    );
  };
  if (cap) crown(shape, cap, base, shell, put);
  else
    for (let j = 0; j < steps; j++) {
      let a = j * band,
        b = (j + 1) * band;
      for (const part of parts) {
        let poly = j ? cut(part, a, true) : part;
        if (j + 1 < steps) poly = cut(poly, b, false);
        for (let i = 1; i + 1 < poly.length; i++) {
          const p = poly[0],
            q = poly[i],
            r = poly[i + 1];
          const area = (q.x - p.x) * (r.z - p.z) - (r.x - p.x) * (q.z - p.z);
          if (Math.abs(area) < 1e-14) continue;
          putRoof(p, top(p.u));
          const l = area < 0 ? q : r,
            m = area < 0 ? r : q;
          putRoof(l, top(l.u));
          putRoof(m, top(m.u));
        }
      }
    }

  const faces: { k: number; length: number; eave: number; doors: number }[] =
    [];
  let perimeter = 0;
  for (let k = 0; k < points.length; k++) {
    const a = points[k],
      b = points[(k + 1) % points.length];
    const length = Math.hypot(a.x - b.x, a.z - b.z) * unit;
    if (length < 0.001) continue;
    const stations: Point[] = [{ ...a, station: perimeter }];
    const end = { ...b, station: perimeter + length };
    const gable = Math.abs(b.u - a.u) > 0.48 * length;
    // Keep the buried footing continuous, including at the low edge of
    // a parcel. Interpolate true ground height at each new strip endpoint.
    if (steps > 1)
      for (let j = 1; j < steps; j++) {
        const u = (b.u >= a.u ? j : steps - j) * band;
        if (u > Math.min(a.u, b.u) + 1e-6 && u < Math.max(a.u, b.u) - 1e-6)
          stations.push(at(stations[0], end, u));
      }
    stations.push(end);
    const loading =
      !film &&
      !tank &&
      !parking &&
      !open &&
      length > 3.2 &&
      (k === (edge < 0 ? longestEdge : edge) ||
        kind === 6 ||
        (kind === 5 && length > 7));
    const cells = clamp(Math.round(length / (kind === 6 ? 3.9 : 9.4)), 1, 14);
    if (!film && !tank && !parking && !open && length > 2.6)
      faces.push({
        k,
        length,
        eave: Math.min(top(a.u), top(b.u)),
        doors: loading ? cells : 0,
      });
    const tag = film
      ? gable
        ? -63
        : -62
      : tank
        ? -68
        : parking
          ? -67
          : open
            ? -70
            : loading
              ? -66
              : -65;
    const bottom = Math.min(base, a.ground, b.ground) - 0.056;
    function corner(p: Point, high: boolean) {
      const y = high ? base + top(p.u) / unit : bottom;
      const m =
        film && gable
          ? p.u / span
          : loading
            ? ((p.station - perimeter) * cells) / length
            : tank
              ? p.station
              : p.station - perimeter;
      put(
        p.x,
        y,
        p.z,
        wall,
        m,
        (y - base) * unit - plinth,
        tag,
        (p.ground - base) * unit - plinth,
      );
    }
    for (let n = 1; n < stations.length; n++) {
      const p = stations[n - 1],
        q = stations[n];
      corner(p, false);
      corner(p, true);
      corner(q, true);
      corner(p, false);
      corner(q, true);
      corner(q, false);
    }
    perimeter += length;
  }
  return { bays, rise: cap?.rise ?? rise, width, depth, cap, faces };
}
