import { BRIDGE, ONE_WAY } from "../street-profile.ts";
import { validFills, type Formation } from "./formations.ts";
import { matchingPage } from "./supplement.ts";

// Centre line in the original 1/128-unit grid. Third coordinate is
// engineering chainage, not a distance along the current user's trip.
type Knot = [number, number, number];
export type Arch = { start: number; end: number } & (
  | { kind: "langer" | "nielsen"; rise: number; bays: number }
  | { kind: "deck"; drops: [number, number] }
  | { kind: "balanced"; drop: number; wing: number }
);
export type Tower = {
  rise: number;
  anchor: number[];
  pitch: number;
  offset: number;
};
type Pair = { mate: number; depth: number; tower?: Tower };
export type Span = {
  // First and last bearing on the tagged centreline, in engineering
  // metres. A short approach can share the first or last source edge.
  bearings?: [number, number];
  pair?: Pair;
  banks?: Formation[];
  arch?: Arch;
  way: number;
  rows: [number, number][];
  line: Knot[];
  section: [number, number, number, number, number];
  supports: number[];
  grade: Knot[];
};
export type SpanEdge = { span: Span; start: number; end: number };
export type Located = { span: Span; m: number; along: boolean };

const tuple = (v: unknown, n: number): v is number[] =>
  Array.isArray(v) && v.length === n && v.every(Number.isFinite);
function archShape(a: Arch, length: number) {
  if (
    !a ||
    !Number.isFinite(a.start) ||
    !Number.isFinite(a.end) ||
    a.start < 0 ||
    a.end > length ||
    a.end - a.start < 35 ||
    a.end - a.start > 300
  )
    return false;
  switch (a.kind) {
    case "langer":
    case "nielsen":
      return (
        Number.isSafeInteger(a.bays) &&
        a.bays >= 6 &&
        a.bays <= 24 &&
        Number.isFinite(a.rise) &&
        a.rise >= 8 &&
        a.rise <= 35
      );
    case "deck":
      return tuple(a.drops, 2) && a.drops.every((d) => d >= 6 && d <= 50);
    case "balanced":
      return (
        Number.isFinite(a.wing) &&
        a.wing >= 16 &&
        a.wing < 0.4 * (a.end - a.start) &&
        Number.isFinite(a.drop) &&
        a.drop >= 5 &&
        a.drop <= 25
      );
    default:
      return false;
  }
}
function shape(s: Span) {
  if (
    !s ||
    !Number.isSafeInteger(s.way) ||
    s.way <= 0 ||
    !tuple(s.section, 5) ||
    s.section.some((w) => w < 0) ||
    !Array.isArray(s.line) ||
    s.line.length < 2 ||
    s.line.length > 100 ||
    !Array.isArray(s.grade) ||
    s.grade.length < 2 ||
    s.grade.length > 32 ||
    !Array.isArray(s.supports) ||
    s.supports.length > 128 ||
    s.supports.some((m) => !Number.isFinite(m) || m < 10 || m > 250)
  )
    return false;
  const [w, l, r, a, b] = s.section;
  if (
    w < 3.5 ||
    w > 8 ||
    l > 2 ||
    r > 2 ||
    Math.max(l + a, r + b) + w / 2 > 8.31
  )
    return false;
  let end = 0;
  for (let j = 0; j < s.line.length; j++) {
    const p = s.line[j];
    if (
      !tuple(p, 3) ||
      !Number.isSafeInteger(p[0]) ||
      !Number.isSafeInteger(p[1])
    )
      return false;
    if (!j && p[2] !== 0) return false;
    if (j) {
      const q = s.line[j - 1];
      const d = (Math.hypot(q[0] - p[0], q[1] - p[1]) * 69) / 128;
      if (!d || Math.abs((p[2] - end) / d - 1) > 0.09) return false;
    }
    end = p[2];
  }
  let length = end;
  if (s.bearings !== undefined) {
    if (
      !tuple(s.bearings, 2) ||
      s.arch ||
      s.pair ||
      s.banks ||
      s.line.length < 3
    )
      return false;
    const [first, last] = s.bearings;
    if (
      !(
        first > 0 &&
        first < s.line[1][2] &&
        last < end &&
        last > s.line[s.line.length - 2][2]
      )
    )
      return false;
    length = last - first;
  }
  if (
    (s.arch !== undefined && !archShape(s.arch, end)) ||
    length < 70 ||
    end > 5000 ||
    Math.abs(s.supports.reduce((a, v) => a + v, 0) - length) > 0.02
  )
    return false;
  for (let j = 0; j < s.grade.length; j++) {
    const p = s.grade[j];
    if (!tuple(p, 3) || p[1] < 2 || p[1] > 80 || Math.abs(p[2]) > 9)
      return false;
    if (!j && p[0] !== 0) return false;
    if (j) {
      const q = s.grade[j - 1],
        d = p[0] - q[0];
      // A cubic's derivative is a quadratic Bézier. All three control
      // values must be bounded, not just the slopes at either end.
      if (d < 5 || Math.abs((300 * (p[1] - q[1])) / d - p[2] - q[2]) > 13)
        return false;
    }
  }
  return s.grade[s.grade.length - 1][0] === end;
}

// Paired carriageways are only supported when both complete alignments
// share one page, run with traffic in opposite directions and agree on
// the cross-section, bearings and heights. Never infer a combined bridge
// solely from parallel plan geometry.
function validMate(s: Span, page: Map<number, Span>) {
  const pair = s.pair;
  if (pair === undefined) return true;
  if (
    !pair ||
    s.arch ||
    pair.mate === s.way ||
    !Number.isFinite(pair.depth) ||
    pair.depth < 1 ||
    pair.depth > 4
  )
    return false;
  const other = page.get(pair.mate);
  const end = s.line.at(-1)!;
  if (
    !other ||
    other.pair?.mate !== s.way ||
    other.pair.depth !== pair.depth ||
    !s.section[3] ||
    s.section[4] ||
    s.section.some((w, i) => w !== other.section[i]) ||
    s.rows.length !== s.line.length - 1 ||
    s.supports.length !== other.supports.length ||
    s.supports.some(
      (m, i) => m !== other.supports[other.supports.length - 1 - i],
    ) ||
    other.line.at(-1)![2] !== end[2] ||
    s.grade.length !== other.grade.length
  )
    return false;
  const total = end[2];
  for (const [i, [m, h, v]] of s.grade.entries()) {
    const [n, y, w] = other.grade[other.grade.length - 1 - i];
    if (
      Math.abs(m + n - total) > 0.01 ||
      Math.abs(h - y) > 0.01 ||
      Math.abs(v + w) > 0.01
    )
      return false;
  }
  const [x, z] = s.line[0],
    dx = end[0] - x,
    dz = end[1] - z;
  const scale = 69 / (128 * Math.hypot(dx, dz));
  const middle = s.section[0] + 2 * s.section[2];
  for (const [u, v, t] of other.line) {
    const a = u - x,
      b = v - z;
    const d = (b * dx - a * dz) * scale;
    if (
      d < middle + 1.2 ||
      d > middle + 5 ||
      Math.abs((a * dx + b * dz) / (dx * dx + dz * dz) - (1 - t / total)) *
        total >
        2
    )
      return false;
  }
  const { tower } = pair;
  if (tower === undefined) return other.pair.tower === undefined;
  const mate = other.pair.tower;
  if (
    !tower ||
    !mate ||
    !Number.isFinite(tower.rise) ||
    tower.rise < 15 ||
    tower.rise > 80 ||
    !Number.isFinite(tower.pitch) ||
    tower.pitch < 3 ||
    !Number.isFinite(tower.offset) ||
    tower.offset < 5 ||
    mate.rise !== tower.rise ||
    mate.pitch !== tower.pitch ||
    mate.offset !== tower.offset ||
    !Array.isArray(tower.anchor) ||
    !Array.isArray(mate.anchor) ||
    tower.anchor.length !== mate.anchor.length ||
    tower.anchor.length < 3 ||
    tower.anchor.length > 18 ||
    tower.offset + tower.pitch * (tower.anchor.length - 1) >= total / 2 - 3
  )
    return false;
  return tower.anchor.every(
    (h, i) =>
      Number.isFinite(h) &&
      h === mate.anchor[i] &&
      h > (tower.anchor[i - 1] ?? 3) + 1 &&
      h < tower.rise - 1,
  );
}

// Validate both the file and each local reference. One compact copy of
// the full span in each touched tile avoids re-starting at a tile edge.
export async function readSpans(
  bytes: ArrayBuffer,
  rows: number[][],
  u: number,
  v: number,
  packet?: unknown[],
): Promise<Span[] | undefined> {
  if (
    !packet ||
    packet.length !== 4 ||
    packet[0] !== 2 ||
    packet[2] !== rows.length ||
    !Array.isArray(packet[3]) ||
    packet[3].length > 32 ||
    !(await matchingPage(bytes, packet[1]))
  )
    return;
  const used = new Set<number>(),
    spans: Span[] = [];
  for (const s of packet[3]) {
    if (
      !shape(s) ||
      !Array.isArray(s.rows) ||
      !s.rows.length ||
      s.rows.length >= s.line.length
    )
      return;
    for (const pair of s.rows) {
      if (!tuple(pair, 2) || !pair.every(Number.isInteger)) return;
      const [i, k] = pair,
        row = rows[i];
      if (
        !row ||
        row[0] < 0 ||
        !(row[5] & BRIDGE) ||
        (s.pair !== undefined && !(row[5] & ONE_WAY)) ||
        used.has(i) ||
        k < 0 ||
        k + 1 >= s.line.length
      )
        return;
      const a = s.line[k],
        b = s.line[k + 1];
      const same = (p: Knot, j: number) =>
        p[0] === u * 16384 + row[j] && p[1] === v * 16384 + row[j + 1];
      if (!(same(a, 1) && same(b, 3)) && !(same(a, 3) && same(b, 1))) return;
      used.add(i);
    }
    spans.push(s);
  }
  const page = new Map(spans.map((s) => [s.way, s]));
  if (
    page.size !== spans.length ||
    !spans.every((s) => validMate(s, page)) ||
    !spans.every((s) => validFills(s, page, rows, u, v, used))
  )
    return;
  return spans;
}

export function levelAt(s: Pick<Span, "grade">, m: number) {
  const knots = s.grade;
  for (let i = 1; i < knots.length; i++) {
    const [x, y, g] = knots[i - 1],
      [X, Y, G] = knots[i];
    if (m > X) continue;
    const d = X - x,
      t = Math.max(0, (m - x) / d),
      u = 1 - t;
    return (
      y + (Y - y) * t * t * (3 - 2 * t) + d * 0.01 * t * u * (g * u - G * t)
    );
  }
  return knots[knots.length - 1][1];
}

// Parallel footways and channel crossings must not acquire this deck.
// Use the same direction and lateral evidence as the tagged road.
export function locate<T extends { line: Knot[] }>(
  span: T,
  x: number,
  z: number,
  dx: number,
  dz: number,
  reach = 1.15,
) {
  if (dx === 0 && dz === 0) return;
  const { line } = span;
  let best = ((reach * 128) / 69) ** 2,
    result: { span: T; m: number; along: boolean } | undefined;
  for (let j = 1; j < line.length; j++) {
    const [a, b, start] = line[j - 1],
      [A, B, end] = line[j];
    const u = A - a,
      v = B - b,
      len2 = u * u + v * v;
    const dot = dx * u + dz * v;
    if (dot * dot < 0.68 * len2 * (dx * dx + dz * dz)) continue;
    const i = x * 128 - a,
      k = z * 128 - b;
    const t = Math.max(0, Math.min(1, (i * u + k * v) / len2));
    const dist = (i - t * u) ** 2 + (k - t * v) ** 2;
    if (dist >= best) continue;
    best = dist;
    result = { span, m: start + t * (end - start), along: dot >= 0 };
  }
  return result;
}

// The exact same horizontal and vertical datum in both directions,
// including when the route covers only the middle of the structure.
export function alignment(span: Span) {
  const { line } = span;
  return (m: number) => {
    let i = 1;
    while (i + 1 < line.length && m > line[i][2]) i++;
    const [x, z, start] = line[i - 1],
      [u, v, end] = line[i];
    const a = u - x,
      b = v - z,
      t = (m - start) / (end - start);
    const len = Math.hypot(a, b);
    return {
      m,
      x: (x + t * a) / 128,
      z: (z + t * b) / 128,
      nx: b / len,
      nz: -a / len,
      top: levelAt(span, m),
    };
  };
}
