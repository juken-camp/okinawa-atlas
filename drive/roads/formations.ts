import type { Span } from "./spans.ts";

type Knot = [number, number, number];
export type Formation = {
  line: Knot[];
  grade: Knot[];
  rows: number[];
  // Independent walk-network lines. Third coordinate is chainage on line.
  paths?: Knot[][];
  // Two marked crossing edges over an access road, in path order.
  entries?: [Knot, Knot, Knot][];
  end: 0 | 1;
  to?: number;
};
export type FormationEdge = { bank: Formation; start: number; end: number };
const across = new WeakMap<Formation, Formation>();
export const sameBank = (a: Formation, b: Formation) =>
  a === b || across.get(a) === b;
export const otherBank = (bank: Formation) => across.get(bank);
const equal = (a: Knot, b: Knot) => a[0] === b[0] && a[1] === b[1];
const triples = (list: unknown): list is Knot[] =>
  Array.isArray(list) &&
  list.length >= 2 &&
  list.length <= 100 &&
  list.every(
    (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite),
  );
const tip = <T>(points: T[], last: boolean) =>
  points[last ? points.length - 1 : 0];

// Same road class and attributes in the base graph as the traced
// survey lines. This is a prefilter only, never proof of a bank.
export const formationCandidate = (row: number[]) =>
  row[0] === 8 && row[5] === 70;

// Reject a walk profile that no longer follows its parent formation.
// Recheck metric scale, direction, offset and chainage. Connections to a
// marked crossing are validated at build time on the source walk graph.
function validPaths(bank: Formation) {
  const { line, paths } = bank;
  if (paths === undefined) return bank.entries === undefined;
  if (!Array.isArray(paths) || !paths.length || paths.length > 16) return false;
  const units = 69 / 128;
  let last = -Infinity;
  const joins = bank.entries;
  let sections = paths;
  if (joins !== undefined) {
    if (!Array.isArray(joins) || !joins.length || joins.length >= paths.length)
      return false;
    const same = (a: Knot, b: Knot) => equal(a, b) && a[2] === b[2];
    let matched = 0;
    sections = [];
    for (const [i, path] of paths.entries()) {
      if (!triples(path)) return false;
      const join = joins[matched];
      if (join !== undefined) {
        if (!triples(join) || join.length !== 3) return false;
        if (same(tip(path, true), join[0])) {
          const after = paths[i + 1];
          if (!triples(after) || !same(after[0], join[2])) return false;
          if (join[1][2] - join[0][2] > 10.8 || join[2][2] - join[1][2] > 10.8)
            return false;
          sections.push(path, join);
          matched++;
          continue;
        }
      }
      sections.push(path);
    }
    if (matched !== joins.length) return false;
  }
  for (const path of sections) {
    if (!triples(path) || path[0][2] < last) return false;
    let side = 0;
    for (const [j, [x, z, m]] of path.entries()) {
      if (
        !Number.isInteger(64 * x) ||
        !Number.isInteger(64 * z) ||
        m < 0 ||
        m > tip(line, true)[2]
      )
        return false;
      if (j) {
        const [a, b, u] = path[j - 1];
        const d = Math.hypot(x - a, z - b) * units;
        if (d < 0.25 || m - u < 0.91 * d - 0.002 || m - u > 1.08 * d + 0.002)
          return false;
      }
      let best = Infinity,
        chain = 0,
        sign = 0;
      for (let k = 1; k < line.length; k++) {
        const [a, b, u] = line[k - 1],
          [A, B, v] = line[k];
        const dx = A - a,
          dz = B - b;
        const t = Math.min(
          1,
          Math.max(0, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz)),
        );
        const d = Math.hypot(x - a - t * dx, z - b - t * dz) * units;
        if (d >= best) continue;
        best = d;
        chain = u + t * (v - u);
        sign = Math.sign((x - a) * dz - (z - b) * dx);
      }
      if (
        best < 2.2 ||
        best > 8.5 ||
        Math.abs(chain - m) > 0.001 ||
        !sign ||
        (side && side !== sign)
      )
        return false;
      side = sign;
      last = m;
    }
  }
  return true;
}

// A road carried by an embankment keeps its original tags, shoulders
// and junctions. Never transfer the bridge bit or attach a grade across
// a crossing in plan. Require *all* of the original rows, in sequence.
export function validFills(
  span: Span,
  page: Map<number, Span>,
  rows: number[][],
  u: number,
  v: number,
  used: Set<number>,
) {
  if (span.banks === undefined) return true;
  if (
    !span.pair ||
    !Array.isArray(span.banks) ||
    span.banks.length < 1 ||
    span.banks.length > 2
  )
    return false;
  const mate = page.get(span.pair.mate)?.banks;
  if (!Array.isArray(mate) || mate.length !== span.banks.length) return false;
  const seen = new Set<number>();
  for (const bank of span.banks) {
    if (
      !bank ||
      !(bank.end === 0 || bank.end === 1) ||
      seen.has(bank.end) ||
      !triples(bank.line) ||
      !triples(bank.grade) ||
      !Array.isArray(bank.rows) ||
      bank.line.length !== bank.rows.length + 1
    )
      return false;
    seen.add(bank.end);
    const forward = bank.end === 1;
    const other = mate.find((b) => b?.end === 1 - bank.end);
    if (
      !other ||
      !triples(other.grade) ||
      other.grade.length !== bank.grade.length
    )
      return false;
    across.set(bank, other);
    const { line, grade } = bank,
      end = tip(line, true);
    const s = tip(span.grade, forward);
    if (
      !equal(line[0], tip(span.line, forward)) ||
      line[0][2] !== 0 ||
      grade[0][0] !== 0 ||
      grade[0][1] !== s[1] ||
      grade[0][2] !== s[2] * (forward ? 1 : -1) ||
      end[2] < 200 ||
      end[2] > 4000 ||
      end[2] !== tip(grade, true)[0]
    )
      return false;
    if (bank.to !== undefined) {
      const next = page.get(bank.to);
      if (
        !next?.pair ||
        next === span ||
        next.pair.mate !== other.to ||
        !equal(end, tip(next.line, !forward))
      )
        return false;
      const t = tip(next.grade, !forward),
        h = tip(grade, true);
      if (h[1] !== t[1] || h[2] !== t[2] * (forward ? 1 : -1)) return false;
    }
    for (let i = 0; i < grade.length; i++) {
      const [m, y, d] = grade[i];
      if (y < 1 || y > 24 || Math.abs(d) > 6 || y !== other.grade[i][1])
        return false;
      if (i) {
        const [a, h] = grade[i - 1];
        if (m - a < 20 || m - a > 60 || Math.abs(h - y) > 0.06 * (m - a))
          return false;
      }
    }
    for (const [i, j] of bank.rows.entries()) {
      const row = rows[j];
      if (
        !Number.isInteger(j) ||
        used.has(j) ||
        !row ||
        !formationCandidate(row)
      )
        return false;
      const a = line[i],
        b = line[i + 1];
      const same = (p: Knot, k: number) =>
        p[0] === row[k] + u * 16384 && p[1] === row[k + 1] + v * 16384;
      const d = (Math.hypot(a[0] - b[0], a[1] - b[1]) * 69) / 128;
      if (
        !same(a, forward ? 1 : 3) ||
        !same(b, forward ? 3 : 1) ||
        d < 0.5 ||
        Math.abs(b[2] - a[2] - d) > 0.002
      )
        return false;
      used.add(j);
    }
    if (!validPaths(bank)) return false;
    if (
      bank.to === undefined &&
      bank.paths &&
      (!triples(other.line) || !equal(end, tip(other.line, true)))
    )
      return false;
  }
  return true;
}
