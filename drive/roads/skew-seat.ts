import type { BufferGeometry } from "three";
import { BRIDGE, UNPAVED } from "../street-profile.ts";
import type { Graph, Link } from "./network.ts";
import type { Station } from "./openings.ts";
import { levelAt, type Span } from "./spans.ts";
import { bearing, changedDeck } from "./grades.ts";
// Only the small, immutable end frame is needed by the bridge batch.
// Keeping a Link on a live ribbon would retain an entire old road graph.
type Face = {
  way: number;
  end: number;
  width: number;
  top: number;
  x: number;
  z: number;
  nx: number;
  nz: number;
};
type Seat = {
  span: Span;
  end: number;
  upper: Link;
  lower: Link;
  m: number;
  run: number;
  half: number;
  first: boolean;
  face: Face;
  datum: number;
};
const clearSpots = new WeakSet<Station>();
export const onSill = (s: Station) => clearSpots.has(s);
const seats = new WeakMap<BufferGeometry, Face[]>();
export function terminalSeat(
  g: BufferGeometry | undefined,
  span: Span,
  m: number,
) {
  return g && seats.get(g)?.find((q) => q.way === span.way && q.end === m);
}

// Identify an actual crossing in the last bay, independent of
// which of the two roads is used as the route. Never bridge a node.
export function skewSeats(graph: Graph, g: BufferGeometry) {
  const result: Seat[] = [];
  for (const edge of graph.links.values()) {
    const mark = edge.structure;
    if (
      !mark ||
      !(edge.bits & BRIDGE) ||
      !(edge.detail?.layer && edge.detail.layer > 0)
    )
      continue;
    const span = mark.span;
    if (span.pair || span.bearings || span.banks?.length) continue;
    const total = span.line[span.line.length - 1][2];
    for (const end of [0, total]) {
      const p =
        mark.start === end ? edge.a : mark.end === end ? edge.b : undefined;
      if (!p || p.links.length !== 2) continue;
      const upper = p.links.find((e) => e !== edge);
      if (
        !upper ||
        upper.kind !== edge.kind ||
        upper.detail?.layer ||
        upper.bits & (BRIDGE | UNPAVED) ||
        upper.detail?.foot ||
        upper.detail?.dm ||
        upper.structure ||
        upper.fill ||
        upper.width < span.section[0] ||
        upper.metres < 8
      )
        continue;
      const into = edge.a === p ? -1 : 1,
        to = upper.a === p ? 1 : -1;
      const ux = to * upper.dx,
        uz = to * upper.dz;
      if (into * (edge.dx * ux + edge.dz * uz) < 0.98) continue;
      const near = new Set<Link>();
      graph.nearby(p, near);
      let seat: Seat | undefined;
      for (const lower of near) {
        if (
          lower === edge ||
          lower === upper ||
          lower.kind > 9 ||
          lower.bits & (BRIDGE | UNPAVED) ||
          lower.detail?.foot ||
          lower.structure ||
          lower.fill ||
          lower.detail?.layer ||
          lower.width < 2.5
        )
          continue;
        if (
          [edge.a, edge.b, upper.a, upper.b].some(
            (q) => q === lower.a || q === lower.b,
          )
        )
          continue;
        const ax = (lower.a.x - p.x) * 69,
          az = (lower.a.z - p.z) * 69;
        const det = into * (edge.dx * lower.dz - edge.dz * lower.dx);
        if (Math.abs(det) < 0.35) continue;
        const station = (ax * lower.dz - az * lower.dx) / det;
        const m = (into * (ax * edge.dz - az * edge.dx)) / det;
        if (
          station >= -0.5 ||
          station < -Math.min(18, edge.metres) ||
          m < 1 ||
          m > lower.metres - 1
        )
          continue;
        // Signed distance to the lower road, measured on the dry
        // continuation. Keep the entire abutment head clear of its edge.
        const a = ux * lower.dz - uz * lower.dx;
        if (a * det <= 0) continue;
        const gap = -station * Math.abs(det);
        // The abutment cap is 74 cm wider than the approach and
        // projects 2.26 m towards the last bay. Include the walking
        // line outside the lower carriageway and a body margin.
        const half = (upper.width + 0.74) / 2;
        const side = Math.abs(ux * lower.dx + uz * lower.dz);
        const run =
          2.26 + (lower.width * 0.5 + 1.16 + half * side - gap) / Math.abs(a);
        if (run < 1 || run > Math.min(13, upper.metres - 6)) continue;
        if (seat && seat.run >= run) continue;
        const along = end ? -1 : 1;
        const h = levelAt(span, end),
          slope = h - levelAt(span, end + along);
        // The tagged edge is in map metres. Restore the engineering
        // chainage before querying the girder profile at the crossing.
        const ratio = Math.abs(mark.end - mark.start) / edge.metres;
        const datum = levelAt(span, end - along * station * ratio);
        // Keep the floor of the existing 6.65 m envelope on dry land.
        if (datum < 7.65 || Math.abs(slope) > 0.08) continue;
        const clear = Math.min(
          40,
          (span.section.reduce((a, b) => a + b, 0) * 0.5 +
            lower.width * 0.5 * side +
            1.2) /
            Math.abs(det) +
            2,
        );
        const face = {
          way: span.way,
          width: upper.width,
          end,
          top: h + slope * run,
          x: p.x + (ux * run) / 69,
          z: p.z + (uz * run) / 69,
          nx: -along * uz,
          nz: along * ux,
        };
        seat = {
          span,
          end,
          upper,
          lower,
          m,
          run,
          half: clear,
          first: upper.a === p,
          face,
          datum,
        };
      }
      if (seat) result.push(seat);
    }
  }
  if (result.length)
    seats.set(
      g,
      result.map((s) => s.face),
    );
  else seats.delete(g);
  return result;
}

// A fitted landing has priority. Its dry approach already connects
// the exact trip height to the registered grade at the bearing.
export function activeSeat(g: BufferGeometry, s: Seat) {
  for (const i of [0, g.attributes.position.count / 2 - 1]) {
    const tip = bearing(g, i);
    if (tip?.span.way === s.span.way && tip.m === s.end) return true;
  }
  return false;
}
export function keepOpening(upper: Station[] | undefined, s: Seat) {
  if (!upper) return;
  const e = s.upper;
  for (const p of upper) {
    const m = ((p.x - e.a.x) * e.dx + (p.z - e.a.z) * e.dz) * 69;
    if ((s.first ? m : e.metres - m) <= s.run + 1.5) clearSpots.add(p);
  }
}
// A measured upper deck cannot move to accommodate its lower road.
// Use exactly the same ceiling on the active route as on the branch.
export function underDeck(
  g: BufferGeometry,
  samples: Station[],
  grade: (x: number, z: number, e: Link, h: number) => number | undefined,
  below: Set<Link>,
) {
  const p = g.attributes.position;
  let lo = p.count,
    hi = -1;
  for (const s of samples) {
    if (
      !s.link ||
      !below.has(s.link) ||
      s.span ||
      s.onWalkway ||
      s.bankPath ||
      s.bits & BRIDGE ||
      g.userData.under?.[s.index] ||
      g.userData.boreFit?.[s.index]
    )
      continue;
    const i = s.index;
    const y = p.getY(2 * i);
    const q = grade(s.x, s.z, s.link, y);
    if (q === undefined || q >= y - 0.000001) continue;
    p.setY(2 * i, q);
    p.setY(2 * i + 1, q);
    lo = Math.min(lo, i);
    hi = Math.max(hi, i);
  }
  if (hi >= lo) changedDeck(g, lo, hi);
}
