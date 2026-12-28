import { BRIDGE } from "../street-profile.ts";
import { matchingPage } from "./supplement.ts";

// Centre line in the original 1/128-unit grid. Third coordinate is
// engineering chainage, not a distance along the current user's trip.
type Knot = [number, number, number];
export type Arch = { start: number; end: number } & (
  | { kind: "langer" | "nielsen"; rise: number; bays: number }
  | { kind: "deck"; drops: [number, number] }
  | { kind: "balanced"; drop: number; wing: number }
);
export type Span = {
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
  if (
    (s.arch !== undefined && !archShape(s.arch, end)) ||
    end < 70 ||
    end > 5000 ||
    Math.abs(s.supports.reduce((a, v) => a + v, 0) - end) > 0.02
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
  return spans;
}

export function levelAt(s: Span, m: number) {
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
) {
  if (dx === 0 && dz === 0) return;
  const { line } = span;
  let best = ((1.15 * 128) / 69) ** 2,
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
