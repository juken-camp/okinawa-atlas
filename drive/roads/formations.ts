import type { Span } from "./spans.ts";

type Knot = [number, number, number];
export type Formation = {
  line: Knot[];
  grade: Knot[];
  rows: number[];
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
  }
  return true;
}
