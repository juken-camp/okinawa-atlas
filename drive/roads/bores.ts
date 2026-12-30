import { matchingPage } from "./supplement.ts";
import { locate } from "./spans.ts";
import * as T from "three";

// Elevation, DEM source, spread in m, outward slope in percent.
// These are surface heights, never a measurement through the hill.
type Triple = [number, number, number];
type Approach = [number, number, number, number];
export type Bore = {
  line: Triple[];
  rows: [number, number][];
  terrain: [Approach | null, Approach | null];
};
const tuple = (v: unknown, n: number): v is number[] =>
  Array.isArray(v) && v.length === n && v.every(Number.isFinite);
const side = (q: unknown) =>
  q === null ||
  (tuple(q, 4) &&
    q[0] > -20 &&
    q[0] < 570 &&
    Number.isInteger(q[1]) &&
    q[1] >= 1 &&
    q[1] <= 4 &&
    q[2] >= 0 &&
    q[2] <= 160 &&
    Math.abs(q[3]) <= 1000);
function valid(b: Bore) {
  if (
    !b ||
    !Array.isArray(b.line) ||
    b.line.length < 2 ||
    b.line.length > 100 ||
    !Array.isArray(b.rows) ||
    !b.rows.length ||
    b.rows.length >= b.line.length ||
    !Array.isArray(b.terrain) ||
    b.terrain.length !== 2 ||
    !b.terrain.every(side)
  )
    return false;
  for (let i = 0; i < b.line.length; i++) {
    const p = b.line[i];
    if (
      !tuple(p, 3) ||
      !Number.isSafeInteger(p[0]) ||
      !Number.isSafeInteger(p[1])
    )
      return false;
    if (i === 0) {
      if (p[2] !== 0) return false;
      continue;
    }
    const a = b.line[i - 1],
      d = (Math.hypot(p[0] - a[0], p[1] - a[1]) * 69) / 128;
    if (!d || Math.abs((p[2] - a[2]) / d - 1) > 0.07) return false;
  }
  const end = b.line[b.line.length - 1][2];
  return end >= 65 && end <= 5000;
}
export async function readBores(
  data: ArrayBuffer,
  rows: number[][],
  u: number,
  v: number,
  packet?: unknown[],
) {
  if (
    !packet ||
    packet.length !== 4 ||
    packet[0] !== 1 ||
    packet[2] !== rows.length ||
    !Array.isArray(packet[3]) ||
    packet[3].length > 64 ||
    !(await matchingPage(data, packet[1]))
  )
    return;
  const used = new Set<number>(),
    out: Bore[] = [];
  for (const b of packet[3]) {
    if (!valid(b)) return;
    for (const pair of b.rows) {
      if (!tuple(pair, 2) || !pair.every(Number.isSafeInteger)) return;
      const [ix, k] = pair,
        row = rows[ix];
      if (
        !row ||
        row[0] < 15 ||
        row[0] > 19 ||
        used.has(ix) ||
        k < 0 ||
        k + 1 >= b.line.length
      )
        return;
      const a = b.line[k],
        z = b.line[k + 1],
        same = (p: Triple, j: number) =>
          p[0] === u * 16384 + row[j] && p[1] === v * 16384 + row[j + 1];
      if (!(same(a, 1) && same(z, 3)) && !(same(a, 3) && same(z, 1))) return;
      used.add(ix);
    }
    out.push(b);
  }
  return out;
}
type Height = (x: number, z: number) => number;
// Only a host sampler carrying its own locally validated pass data
// can calibrate a pair. Direct road builds keep the island datum.
export type PassGuide = (
  positions: ArrayLike<number>,
  levels: number[],
  step: number,
  marks: ReadonlyMap<number, number>,
) => boolean;
type PassField = {
  guide?: ReadonlyMap<Bore, PassGuide>;
  matches: (b: Bore) => boolean;
  weight: Height;
  profiles: ReadonlyMap<string, unknown[]>;
};
const passes = new WeakMap<Height, PassField>();
export function registerPasses(height: Height, field: PassField) {
  passes.set(height, field);
}
export function passFor(height: Height) {
  return passes.get(height);
}
export function portalLevels(b: Bore, height: Height) {
  const paired = passFor(height)?.matches(b);
  const end = b.line[b.line.length - 1],
    length = end[2],
    start = b.line[0];
  const surface = (p: Triple) => 69 * (height(p[0] / 128, p[1] / 128) + 0.002);
  const a = surface(start),
    z = surface(end);
  const [l, r] = b.terrain;
  // Never use an approach on top of a cliff or a mixture of scales
  // for grade. Keep local vertical alignment on the broad island DEM.
  const reliable =
    l &&
    r &&
    l[1] === r[1] &&
    l[1] <= 3 &&
    Math.max(l[2], r[2]) <= 2.75 &&
    Math.abs(l[0] - r[0]) <= length * 0.065;
  const bound = Math.min(38, length * 0.034);
  let y = a,
    Y = z;
  let submerged = false;
  if (reliable) {
    // A shared vertical translation retains the measured difference
    // without lifting a mouth into mid-air. Limit a cut in the approach.
    const datum = Math.min(a - l[0], z - r[0]);
    submerged = Math.max(l[0], r[0]) < -2 && Math.min(l[3], r[3]) >= 1.5;
    // Some coastal relief pixels underestimate the high mouth. With
    // both independent approaches on land, a shared downward correction
    // alone can push the other approach under the sea. Bound that cut
    // against its own exterior data, leaving the undersea case intact.
    const floor = (base: number, measured: number) =>
      submerged ? -9 : Math.max(0.14, Math.min(4, base * 0.6, measured * 0.6));
    // Permit a small fill on the lower side to reduce a much deeper
    // cut at the opposite mouth. A DEM with a large shared bias is
    // no reason to excavate both sides of a pass still further.
    const difference = Math.abs(a - l[0] - (z - r[0]));
    // A host that already reconciled both approaches can leave the
    // natural ridge above each mouth. Keep the common road offset
    // small in this case, without relaxing the original cut bounds.
    const offset = submerged
      ? Math.min(datum, 0)
      : Math.min(
          paired ? 1.5 : Infinity,
          datum + Math.min(1.25, difference * 0.5),
        );
    y = Math.max(Math.min(floor(a, l[0]), a), a - bound, l[0] + offset);
    Y = Math.max(Math.min(floor(z, r[0]), z), z - bound, r[0] + offset);
  }
  // A low-confidence pair can still remove a mountain from the drive.
  // Avoid creating a cliff with a straight line over a short underpass.
  if (Math.abs(y - Y) > 0.071 * length) return;
  const slope = (a: Approach | null) =>
    reliable && a && Math.abs(a[3]) <= 8 ? a[3] * 0.01 : undefined;
  const begin = slope(l),
    endGrade = slope(r);
  function road(m: number) {
    const t = m / length,
      u = 1 - t;
    if (!submerged || begin === undefined || endGrade === undefined)
      return T.MathUtils.lerp(y, Y, t);
    // Both approaches descend below sea level. The inferred sag matches
    // their tangents, not a surveyed minimum depth.
    return (
      y +
      (Y - y) * t * t * (3 - 2 * t) -
      length * t * u * (u * begin + t * endGrade)
    );
  }
  return { road, begin, endGrade, length, reliable: !!reliable };
}

type Match = { index: number; m: number; along: boolean };
export function traceBore(
  b: Bore,
  p: T.BufferAttribute,
  n: number,
  step: number,
  add: (run: Match[]) => void,
) {
  let x0 = Infinity,
    x1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity;
  for (const [x, z] of b.line) {
    x0 = Math.min(x0, x / 128);
    x1 = Math.max(x1, x / 128);
    z0 = Math.min(z0, z / 128);
    z1 = Math.max(z1, z / 128);
  }
  const x = (i: number) => (p.getX(2 * i) + p.getX(2 * i + 1)) / 2,
    z = (i: number) => (p.getZ(2 * i) + p.getZ(2 * i + 1)) / 2;
  let run: Match[] = [];
  const finish = () => {
    if (
      run.length &&
      run[run.length - 1].index - run[0].index >= Math.ceil(6 / step)
    )
      add(run);
    run = [];
  };
  for (let i = 0; i <= n; i++) {
    const u = x(i),
      v = z(i);
    if (u < x0 - 0.02 || u > x1 + 0.02 || v < z0 - 0.02 || v > z1 + 0.02)
      continue;
    const a = Math.max(0, i - 1),
      q = Math.min(n, i + 1);
    const hit = locate(b, u, v, x(q) - x(a), z(q) - z(a));
    if (!hit) continue;
    const last = run[run.length - 1];
    if (
      last &&
      (last.index !== i - 1 ||
        last.along !== hit.along ||
        Math.abs(last.m - hit.m) > step * 1.21 + 0.04)
    )
      finish();
    run.push({ index: i, m: hit.m, along: hit.along });
  }
  finish();
}
