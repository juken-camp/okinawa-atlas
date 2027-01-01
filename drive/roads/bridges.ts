import { terminalSeat } from "./skew-seat.ts";
import type { Details, SectionPoint } from "./details.ts";
import { deckTail, tailAxis, tailShift } from "./deck-tail.ts";
import type { Pickets } from "./pickets.ts";
import type { Station } from "./openings.ts";
import { alignment, levelAt, type Span } from "./spans.ts";
import { raisedArch } from "./steel.ts";
import { fan } from "./stays.ts";
import { approachTurns } from "./span-footways.ts";
import { walkBank } from "./bank-wing.ts";
import { bearing } from "./grades.ts";
import type { BufferGeometry } from "three";
import type { Segment } from "./network.ts";

type Frame = SectionPoint & { m: number; top: number };
export type Alignment = (m: number) => Frame;
type Profile = [number, number, number][];
type RailWalls = (span: Span) => number[] | undefined;

// Join sections on the same deck. With the whole structure in frame,
// cap the outer ends only, not the joints between successive sections.
function loft(
  b: Details,
  at: Alignment,
  knots: number[],
  profile: (f: Frame) => Profile,
) {
  let last = -1;
  for (let i = 0; i < knots.length; i++) {
    const s = at(knots[i]);
    const section = profile(s),
      n = section.length;
    const index = b.row(s, s.top, section);
    if (last >= 0) {
      // Only the two surveyed box profiles register a girder row.
      // Their middle edge is the continuous top sheet, bounded by
      // the actual bearing stations, width and vertical alignment.
      const top = b.girders.at(-3) === index ? n / 2 - 1 : -1;
      b.strip(last, index, n, top);
      b.faces.push(
        last,
        index,
        last + n - 1,
        last + n - 1,
        index,
        index + n - 1,
      );
    }
    if (!i || i === knots.length - 1) b.cap(index, n);
    last = index;
  }
}

function column(
  b: Details,
  s: Frame,
  r: number,
  lo: number,
  hi: number,
  w: number,
  d: number,
  cap: number,
) {
  const seat = hi - (cap ? 1.15 : 0);
  if (hi - lo < 0.08) return;
  b.post(
    s,
    lo,
    r,
    0,
    w,
    d,
    Math.max(0.05, seat - lo),
    lo < 0 ? 0x6f796f : 0xb9b9ae,
    0x918e86,
  );
  if (cap) {
    const section: Profile = [
      [r - w / 2, -d * 0.28, 0x777c78],
      [r - cap / 2, 0.68, 0xb4b4ab],
      [r - cap / 2, 1, 0xc9c8bf],
      [r + cap / 2, 1, 0xc9c8bf],
      [r + cap / 2, 0.68, 0xb4b4ab],
      [r + w / 2, -d * 0.28, 0x777c78],
    ];
    const a = b.row(s, seat, section, -d * 0.5),
      q = b.row(s, seat, section, d * 0.5);
    b.cap(a, 6);
    b.cap(q, 6);
    b.strip(a, q, 6);
    for (const side of [-1, 1])
      b.post(
        s,
        hi - 0.16,
        r + side * cap * 0.26,
        0,
        0.84,
        1.1,
        0.22,
        0x434c4c,
        0x828b8a,
      );
  }
  if (lo < 0 && hi > 2.4) {
    b.post(s, -0.65, r, 0, w + 0.24, d + 0.24, 1.35, 0x505d56, 0x727c71);
    b.post(s, 0.7, r, 0, w + 0.16, d + 0.16, 0.23, 0x8d887b, 0xc1bdb2);
  }
}

function underArch(b: Details, span: Span, at: Alignment, r: number) {
  const a = span.arch;
  if (!a || (a.kind !== "deck" && a.kind !== "balanced")) return;
  const { start, end } = a;
  const single = a.kind === "deck";
  // Distances down from the deck. Use different spring heights for a
  // sloping crossing. In a balanced bridge each side is a half-arch.
  const depth = (m: number) => {
    if (a.kind === "deck") {
      const t = (m - start) / (end - start);
      return (
        2.7 + (2 * t - 1) ** 2 * ((1 - t) * a.drops[0] + t * a.drops[1] - 2.7)
      );
    }
    const d = Math.min(m - start, end - m);
    const t =
      d < a.wing
        ? d / a.wing
        : (end - start - 2 * d) / (end - start - 2 * a.wing);
    return 1.47 + (a.drop - 1.47) * t * t;
  };
  const marks = single
    ? [start, end]
    : [start, start + a.wing, end - a.wing, end];
  const knots = [start];
  for (let i = 1; i < marks.length; i++) {
    const m = marks[i - 1],
      d = marks[i] - m,
      n = Math.ceil(d / 4);
    for (let k = 1; k <= n; k++) knots.push(m + (d * k) / n);
  }
  const t = single ? 2.5 : 1.25,
    w = single ? 3.35 : 3.18;
  loft(b, at, knots, (s) => {
    const y = -depth(s.m);
    return [
      [r - w + 0.24, y - t, 0x777974],
      [r - w, y - t * 0.63, 0xaaaca5],
      [r - w, y, 0xd0cfc4],
      [r + w, y, 0xd0cfc4],
      [r + w, y - t * 0.63, 0xaaaca5],
      [r + w - 0.24, y - t, 0x777974],
    ];
  });
  if (single) {
    for (const m of [start, end]) {
      const s = at(m);
      column(b, s, r, -3, s.top - depth(m) + 0.8, 8.3, 6.6, 0);
    }
  } else {
    for (let k = 1; k < 3; k++) {
      const m = marks[k],
        s = at(m);
      column(b, s, r, -3, s.top - depth(m), 7.42, 3.75, 0);
      b.post(s, s.top - depth(m) - 1.2, r, 0, 8, 4.1, 1.8, 0x8c8a82, 0xb9b8ac);
    }
    for (let i = 1; i < marks.length; i++) {
      const m = marks[i - 1],
        d = marks[i] - m,
        n = Math.round(d / 11);
      for (let k = 1; k < n; k++) {
        const s = at(m + (d * k) / n);
        column(b, s, r, s.top - depth(s.m) - 0.2, s.top - 1.24, 5.85, 0.74, 0);
      }
    }
  }
  return depth;
}

// Outside the registered slab, finish only the verified walking
// connection between the route and the sidewalk. The ordinary path
// has no railings or lane markings. Its sides return into the bank.
function walkApron(
  b: Details,
  s: Station,
  f: Frame,
  span: Span,
  along: boolean,
  d: number,
  top: number,
  height: (x: number, z: number) => number,
) {
  const [width, l, r, L, R] = span.section;
  const side = L ? 1 : -1;
  const inner = width * 0.5 + (L ? l : r);
  const outer = inner + (L || R);
  const first = side > 0 ? inner : -outer;
  const last = side > 0 ? outer : -inner;
  const sign = along ? 1 : -1;
  const land = { x: s.x, z: s.z, nx: s.nx * sign, nz: s.nz * sign };
  const outward = f.m ? 1 : -1;
  const half = Math.min(s.width * 0.5, 1);
  if (land.nx * f.nx + land.nz * f.nz < 0.9) {
    // A preceding bend can rotate the smoothed ribbon cap. Keep
    // its real corners if the mapped tangent is straight and each
    // section lies wholly behind the other section's facing plane.
    if (sign * (s.dz * f.nx - s.dx * f.nz) < 0.98) return;
    const x = (land.x - f.x) * 69,
      z = (land.z - f.z) * 69;
    const turn = outward * (land.nz * f.nx - land.nx * f.nz);
    if (outward * (z * f.nx - x * f.nz) <= half * Math.abs(turn)) return;
    const run = outward * (z * land.nx - x * land.nz);
    if (run + Math.min(first * turn, last * turn) <= 0) return;
  }
  const slope = f.top - levelAt(span, f.m - outward);
  // Finish the measured grade with a quadratic that meets the
  // actual trip height and is tangent to the deck at the joint.
  const bow = d > 8 ? (top - 0.029 - f.top - slope * d) / (d * d) : 0;
  const row = (p: SectionPoint, m: number, low: number, high: number) => {
    const y = f.top + 0.017 + slope * m + bow * m * m;
    const edge = (u: number) =>
      Math.min(
        -1.32,
        69 * height(p.x + (p.nx * u) / 69, p.z + (p.nz * u) / 69) - y - 0.44,
      );
    const k = b.row(p, y, [
      [low, edge(low), 0x615649],
      [low, -0.14, 0x949183],
      [low, 0, 0x969794],
      [high, 0, 0x969794],
      [high, -0.14, 0x949183],
      [high, edge(high), 0x615649],
    ]);
    b.walkEnds.push(k + 2, m, 0, k + 3, m, high - low);
    return k;
  };
  // Return beneath the last ribbon triangles; the float world
  // coordinates can leave an exposed hairline at a skew cap.
  land.x -= (land.nz * outward * 0.075) / 69;
  land.z += (land.nx * outward * 0.075) / 69;
  let a = row(land, d + 0.075, -half, half);
  b.cap(a, 6);
  let back = { ...land, m: d + 0.075 };
  const turns = approachTurns(span, f.m, d);
  // Include the centre of the measured sidewalk. The very
  // last cross-section still uses its two exact curb limits.
  if (d > 8)
    turns.push({
      ...f,
      m: 0,
      x: f.x + (f.nx * (first + last)) / (2 * 69),
      z: f.z + (f.nz * (first + last)) / (2 * 69),
    });
  for (const turn of turns) {
    const gap = back.m - turn.m;
    const count = Math.ceil(gap / 6);
    for (let i = 1; i <= count; i++) {
      if (i === count && !turn.m) break;
      const t = i / count;
      const dx = back.nx + (turn.nx - back.nx) * t,
        dz = back.nz + (turn.nz - back.nz) * t;
      const len = Math.hypot(dx, dz);
      const point = {
        x: back.x + (turn.x - back.x) * t,
        z: back.z + (turn.z - back.z) * t,
        nx: dx / len,
        nz: dz / len,
      };
      const z = row(point, back.m - gap * t, -half, half);
      b.strip(a, z, 6);
      a = z;
    }
    back = turn;
  }
  const z = row(f, 0, first, last);
  b.cap(z, 6);
  b.strip(a, z, 6);
}

// A trip ending on land and a mapped bridge seldom have identical
// sample positions or tangent. Fit a short expansion joint in metres
// between the two cross sections. Only run on a confirmed shared node,
// including the small wedge on the outside of a skew bearing.
function joint(
  b: Details,
  g: BufferGeometry,
  s: Station,
  off: Map<number, unknown>,
  height?: (x: number, z: number) => number,
) {
  const point = bearing(g, s.index);
  if (!point || !off.has(point.span.way)) return;
  const { span, m, along } = point;
  const at = alignment(span);
  const dir = m === 0 ? 1 : -1;
  const f = at(m),
    bridge = at(m + dir * 0.22);
  if (point.path) {
    const d = point.walkDistance;
    if (height && d !== undefined && d > 0)
      walkApron(
        b,
        s,
        f,
        span,
        along,
        d,
        69 * g.attributes.position.getY(2 * s.index),
        height,
      );
    return;
  }
  // A trip may end before the joint. Keep the short expansion
  // joint at the bearing, never stretch it over the approach asphalt.
  const land = {
    x: point.setback ? f.x : s.x,
    z: point.setback ? f.z : s.z,
    nx: point.axis?.nx ?? (along ? s.nx : -s.nx),
    nz: point.axis?.nz ?? (along ? s.nz : -s.nz),
  };
  const [width, l, r, p, q] = span.section;
  const left = width / 2 + l,
    right = width / 2 + r;
  const skew = Math.abs(f.nx * land.nz - f.nz * land.nx);
  const distance = Math.hypot(f.x - land.x, f.z - land.z) * 69;
  const length = 0.17 + distance + skew * Math.max(left + p, right + q);
  const gradient = (at(m + dir * 2).top - f.top) * 0.5;
  function shoe(
    start: number,
    end: number,
    y0: number,
    y1: number,
    colour: number,
  ) {
    // The approach may meet the narrow shoe on a skew. Close its
    // underside at the same level as the adjoining approach slab.
    const bottom = point?.setback ? -0.16 : -0.174;
    function cross(h: number): Profile {
      return [
        [start, bottom, 0x686e70],
        [start, h, colour],
        [end, h, colour],
        [end, bottom, 0x686e70],
      ];
    }
    const a = b.row(land, f.top - gradient * length, cross(y0), -dir * length);
    const v = b.row(bridge, bridge.top, cross(y1));
    b.strip(a, v, 4);
    if (point?.setback) b.faces.push(a + 3, v + 3, a, a, v + 3, v);
    b.cap(a, 4);
    b.cap(v, 4);
  }
  shoe(-right, left, -0.008, -0.007, 0x545853);
  for (const side of [-1, 1]) {
    const walk = side > 0 ? p : q;
    if (!walk) continue;
    const inner = side > 0 ? left : right;
    const lift =
      g.userData.footLift?.(
        s.m,
        (along ? side : -side) * (inner + walk * 0.5),
      ) ?? 0;
    shoe(side * inner, side * (inner + walk), lift + 0.003, 0.02, 0x8a8e88);
  }
}

// Continue the slab across both shoulders, using the measured
// asymmetric footways. Background asphalt is recessed away from joints.
export function externalDeck(
  span: Pick<Span, "section">,
  b: Details,
  slats: Pickets,
  at: Alignment,
  knots: number[],
  slabOnly = false,
  walls?: number[],
) {
  const [road, l, r, walkL, walkR] = span.section;
  const left = road * 0.5 + l,
    right = road * 0.5 + r;
  const profile: Profile = [
    [-right - walkR, -0.49, 0x656c6f],
    [-right - walkR, -0.16, 0x8e9593],
    [left + walkL, -0.16, 0x8e9593],
    [left + walkL, -0.49, 0x656c6f],
  ];
  loft(b, at, knots, () => profile);
  if (slabOnly) return;
  for (const sign of [-1, 1]) {
    const d = sign > 0 ? left : right,
      walk = sign > 0 ? walkL : walkR;
    const edge = d + walk,
      r = edge + 0.03,
      y = walk ? 0.017 : -0.105;
    const section = (p: Profile) =>
      loft(b, at, knots, () => p.map(([x, h, c]) => [x * sign, h, c]));
    if (walk) {
      const first = b.position.length / 3;
      for (let i = 0; i < knots.length; i++) {
        const s = at(knots[i]);
        b.walks.push(first + 5 * i, s.m, walk, 8);
        // The walking graph uses this side of an existing span. Record
        // only the inside of its top rail, never a curb or an end cap.
        if (walls && i) {
          const p = at(knots[i - 1]),
            offset = (sign * (r - 0.065)) / 69;
          walls.push(
            p.x + p.nx * offset,
            p.z + p.nz * offset,
            s.x + s.nx * offset,
            s.z + s.nz * offset,
          );
        }
        slats.edge(s, b.ox, b.oz, s.top + y, sign * r, i === 0);
      }
      section([
        [d, -0.185, 0x757977],
        [d, y - 0.036, 0xa3a49f],
        [d + 0.045, y, 0xb5b6b0],
        [edge, y, 0xaaaead],
        [edge, -0.185, 0x848986],
      ]);
    }
    section([
      [r - 0.13, -0.465, 0x696e6b],
      [r - 0.13, y + 0.163, 0xafafa7],
      [r - 0.087, y + 0.201, 0xd0d0ca],
      [r + 0.124, y + 0.201, 0xbfc2be],
      [r + 0.159, y + 0.16, 0x8d9495],
      [r + 0.159, -0.465, 0x6c7376],
    ]);
    for (const h of [y + 0.49, y + (walk ? 1.14 : 0.99)]) {
      section([
        [r - 0.065, h - 0.058, 0x707b7d],
        [r - 0.065, h + 0.044, 0xacb6b9],
        [r + 0.065, h + 0.044, 0xb0babc],
        [r + 0.065, h - 0.058, 0x889297],
      ]);
    }
    const pitch = walk ? 2 : 2.5;
    for (
      let m = Math.ceil(knots[0] / pitch) * pitch;
      m < knots[knots.length - 1];
      m += pitch
    ) {
      const s = at(m);
      b.post(
        s,
        s.top + y + 0.188,
        sign * r,
        0,
        0.106,
        0.119,
        walk ? 0.96 : 0.82,
        0x717c7f,
        0xabafb0,
      );
    }
  }
}

// Reciprocal surveyed spans have separate driving and walking surfaces,
// but one load-bearing section. The source lines can differ from the
// nominal median spacing, so preserve each route and fit the island to
// the measured gap. Work in station metres even on unequal polylines.
function pairedDeck(
  b: Details,
  steel: Details,
  slats: Pickets,
  span: Span,
  mate: Span,
  off: Map<number, unknown>,
  active: Map<number, Interval>,
  rail?: RailWalls,
) {
  const pair = span.pair!;
  const a = alignment(span),
    z = alignment(mate);
  const [road, l, r, path] = span.section;
  const total = span.line[span.line.length - 1][2];
  const mid: Alignment = (m) => {
    const p = a(m),
      q = z(total - m);
    const x = p.nx - q.nx,
      y = p.nz - q.nz,
      w = Math.hypot(x, y);
    return {
      m,
      x: (p.x + q.x) / 2,
      z: (p.z + q.z) / 2,
      nx: x / w,
      nz: y / w,
      top: (p.top + q.top) / 2,
    };
  };
  const room = (s: Frame) => {
    const p = a(s.m),
      q = z(total - s.m);
    return ((p.x - q.x) * s.nx + (p.z - q.z) * s.nz) * 69 - road - 2 * r;
  };
  const width = road + l + r + path;
  const seats: number[] = [],
    samples: number[] = [];
  let start = 0;
  for (const d of span.supports) {
    const n = Math.ceil(d / 4);
    for (let i = 0; i < n; i++) samples.push(start + (i * d) / n);
    start += d;
    seats.push(start);
  }
  // Include both original polylines so an extra vertex on just one bank
  // cannot leave a diagonal crack at the median.
  const knots = samples
    .concat(
      total,
      span.line.map((p) => p[2]),
      mate.line.map((p) => total - p[2]),
    )
    .sort((a, b) => a - b)
    .filter((m, i, v) => !i || m - v[i - 1] > 0.01);
  if (off.has(span.way))
    externalDeck(span, b, slats, a, knots, false, rail?.(span));
  if (off.has(mate.way))
    externalDeck(
      mate,
      b,
      slats,
      z,
      knots.map((m) => total - m).reverse(),
      false,
      rail?.(mate),
    );
  // Use the stationing of each line separately. Only the crossbeam
  // and centre divider are shared by the two carriageways.
  const atA = active.get(span.way),
    atB = active.get(mate.way);
  if (atA && (atA.before || atA.after)) completeDeck(atA, b, slats, a, knots);
  if (atB && (atB.before || atB.after))
    completeDeck(atB, b, slats, z, knots.map((m) => total - m).reverse());
  const left = medianEdge(atA, a),
    right = medianEdge(atB, z);
  loft(b, mid, knots, (s) => {
    const w = room(s) * 0.5;
    const near = Math.max(0.24, w + (left?.(s.m) ?? 0));
    const far = Math.max(0.24, w + (right?.(total - s.m) ?? 0));
    return [
      [-far - 0.16, -0.51, 0x757b76],
      [-far - 0.12, 0.136, 0x999b8e],
      [-far + 0.11, 0.172, 0xb4b5a6],
      [near - 0.11, 0.172, 0xb4b5a6],
      [near + 0.12, 0.136, 0x999b8e],
      [near + 0.16, -0.51, 0x757b76],
    ];
  });
  const base = pair.tower ? 8.4 : 9.1;
  loft(b, mid, knots, (s) => {
    const w = width + room(s) * 0.5 - 0.13;
    b.girders.push(b.position.length / 3, s.m, 10);
    return [
      [-base + 0.22, -pair.depth, 0x686c69],
      [-base, -pair.depth + 0.18, 0x898e8d],
      [-base - 0.35, -0.89, 0xb2b3ac],
      [-w, -0.46, 0x797f7d],
      [-w, -0.38, 0xbfc2be],
      [w, -0.38, 0xbfc2be],
      [w, -0.46, 0x797f7d],
      [base + 0.35, -0.89, 0xb2b3ac],
      [base, -pair.depth + 0.18, 0x898e8d],
      [base - 0.22, -pair.depth, 0x686c69],
    ];
  });
  for (const m of seats.slice(0, -1)) {
    const s = mid(m),
      hi = s.top - pair.depth;
    const main = pair.tower && Math.abs(m - total / 2) < 0.1;
    const w = base * 2,
      d = main ? 5.5 : 1.55;
    column(b, s, 0, -2.7, hi - 0.16, w, d, 0);
    b.post(s, hi - 0.68, 0, 0, w + 0.52, d + 0.31, 0.52, 0x858986, 0xc3c4bc);
    for (const part of [-1, 0, 1])
      b.post(
        s,
        hi - 0.18,
        part * w * 0.36,
        0,
        1.3,
        1.04,
        0.26,
        0x3f4d50,
        0x646f70,
      );
  }
  for (const m of [0, total]) {
    const s = mid(m),
      w = 2 * width + room(s),
      dir = m ? -1 : 1;
    b.post(
      s,
      -2.7,
      0,
      -dir * 0.5,
      w + 0.39,
      2.68,
      s.top + 1.49,
      0x89897f,
      0xb0b0aa,
    );
    b.post(
      s,
      s.top - 1.34,
      0,
      -dir * 0.5,
      w + 0.59,
      3.14,
      1.02,
      0x858781,
      0xbdbcb5,
    );
  }
  if (pair.tower)
    fan(steel, slats, mid, total / 2, room(mid(total / 2)), pair.tower);
  return seats.length - 1;
}

// The two routed centrelines and the grid for the paired support
// structure are independently quantised. Use only the lateral residual
// of the active side to fit its median kerb, in its own stationing.
function medianEdge(interval: Interval | undefined, at: Alignment) {
  if (!interval?.lane) return;
  const rows = interval.lane
    .map((s) => {
      const m = s.span!.m,
        p = at(m);
      const delta = 69 * ((s.x - p.x) * p.nx + (s.z - p.z) * p.nz);
      return { m, delta };
    })
    .sort((a, b) => a.m - b.m);
  const before = interval.before && tailShift(interval.before.tip);
  const after = interval.after && tailShift(interval.after.tip);
  const first = rows[0],
    last = rows[rows.length - 1];
  return (m: number) => {
    if (m < first.m) return first.delta * (before?.weight(m) ?? 0);
    if (m > last.m) return last.delta * (after?.weight(m) ?? 0);
    let i = 0,
      j = rows.length - 1;
    while (i + 1 < j) {
      const k = (i + j) >>> 1;
      if (rows[k].m < m) i = k;
      else j = k;
    }
    const a = rows[i],
      b = rows[j];
    return b.m === a.m
      ? a.delta
      : a.delta + (b.delta - a.delta) * ((m - a.m) / (b.m - a.m));
  };
}

type Interval = {
  lane?: Station[];
  span: Span;
  from: number;
  to: number;
  walls?: number[];
  before?: { limit: number; tip: Station };
  after?: { limit: number; tip: Station };
};
function completeDeck(
  interval: Interval,
  b: Details,
  slats: Pickets,
  at: Alignment,
  boundaries: number[],
) {
  const { span, before, after } = interval;
  function add(tip: Station, edge: number, sign: number) {
    const deck = boundaries.filter((m) => (m - edge) * sign > 0.01);
    if (!deck.length) return;
    // Sample the transition between the routed centreline and the
    // surveyed chord, even when the next structural station is far.
    const tail = [edge];
    if (sign < 0) deck.reverse();
    for (const m of deck) {
      const prev = tail[tail.length - 1];
      const n =
        Math.abs(prev - edge) < 22 ? Math.ceil(Math.abs(m - prev) / 2.5) : 1;
      for (let k = 1; k < n; k++) tail.push(prev + ((m - prev) * k) / n);
      tail.push(m);
    }
    if (sign < 0) tail.reverse();
    const axis = tailAxis(tip, at);
    externalDeck(span, b, slats, axis, tail, true);
    deckTail(b, slats, span, axis, tail, tip, interval.walls);
  }
  if (before && before.limit < interval.from)
    add(before.tip, interval.from, -1);
  if (after && after.limit > interval.to) add(after.tip, interval.to, 1);
}
function render(
  span: Span,
  b: Details,
  steel: Details,
  slats: Pickets,
  interval: Interval,
  offRoute = false,
  rail?: RailWalls,
  geo?: BufferGeometry,
) {
  const { before, after } = interval;
  const from = before?.limit ?? interval.from,
    to = after?.limit ?? interval.to;
  const at = alignment(span);
  const [road, l, h, p, q] = span.section;
  const r = (l + p - h - q) / 2,
    width = road + l + h + p + q;
  const { arch: a } = span;
  if (
    a &&
    a.end > from &&
    a.start < to &&
    (a.kind === "langer" || a.kind === "nielsen")
  ) {
    raisedArch(steel, slats, at, a, r, width);
  }
  const drop = underArch(b, span, at, r);
  const knots: number[] = [],
    seats: number[] = [];
  const first = span.bearings?.[0] ?? 0;
  let start = first;
  for (const d of span.supports) {
    const n = Math.ceil(d / 9);
    for (let k = 0; k < n; k++) knots.push(start + (d * k) / n);
    start += d;
    seats.push(start);
  }
  knots.push(start);
  const web = (length: number) => Math.min(4.1, Math.max(1.46, length * 0.043));
  const apron = (m: number) => {
    if (a && m >= a.start - 1.5 && m <= a.end + 1.5)
      return a.kind === "deck" ? 1.78 : 1.5;
    const k = seats.findIndex((p) => p >= m);
    const d = span.supports[k],
      t = k < 0 ? 0.5 : (seats[k] - m) / d;
    if (k < 0) return 1.6;
    const girder = web(d),
      x = Math.abs(2 * t - 1);
    const thickening = 0.24 * x ** 4;
    if (a || span.pair) return girder + thickening;
    // Use one depth at each common pier, regardless of which way
    // the centreline runs. Ease the haunches into the shallower
    // middle of an isolated long span. Sample the same profile for
    // the bearing and the actual girder, even at extra map vertices.
    const left = web(span.supports[k - 1] ?? d),
      right = web(span.supports[k + 1] ?? d);
    const mid = Math.min(girder, Math.max(left, right));
    const seat = Math.max(girder, t > 0.5 ? left : right);
    return mid + (seat - mid) * x * x * (3 - 2 * x) + thickening;
  };
  // Box, tapered webs, cantilever of the slab. Cast in a single batch
  // with the parapets. Do not add any fill to the sea surface.
  const w = Math.min(3.1, 0.29 * width);
  const boundaries = knots
    .concat(span.line.map((p) => p[2]))
    .sort((a, b) => a - b)
    .filter(
      (m, i, v) => m > from - 12 && m < to + 12 && (!i || m - v[i - 1] > 0.01),
    );
  const girder = span.bearings
    ? boundaries.filter((m) => m >= first && m <= start)
    : boundaries;
  if (girder.length > 1)
    loft(b, at, girder, (s) => {
      const y = -apron(s.m);
      b.girders.push(b.position.length / 3, s.m, 8);
      return [
        [r - w + 0.27, y, 0x656c6f],
        [r - w, y + 0.18, 0x8f9696],
        [r - w, -0.86, 0xb9bab3],
        [r - width * 0.48, -0.47, 0x888d8d],
        [r + width * 0.48, -0.47, 0x888d8d],
        [r + w, -0.86, 0xb9bab3],
        [r + w, y + 0.18, 0x8f9696],
        [r + w - 0.27, y, 0x656c6f],
      ];
    });
  if (offRoute && boundaries.length > 1)
    externalDeck(span, b, slats, at, boundaries, false, rail?.(span));
  if (before || after) completeDeck(interval, b, slats, at, boundaries);
  // Even a trip starting exactly on the first expansion joint must have
  // something beneath the end of the deck. Bury the foot below terrain.
  for (const dir of [1, -1]) {
    if (dir > 0 ? from > first + 5 : to < start - 5) continue;
    let s = at(dir > 0 ? first : start),
      h = s.top;
    const seat = terminalSeat(geo, span, s.m);
    const shift = seat ? 0 : r;
    const depth = seat?.width ?? width;
    if (seat) {
      // Span the opening under the mapped dry approach only. Leave
      // the road surface, joint, guard and registered girder in place.
      const section = (radius: number, mid: number) =>
        [
          [mid - radius, -1.4, 0x656c6f],
          [mid - radius, -0.18, 0x9c9a91],
          [mid + radius, -0.18, 0x9c9a91],
          [mid + radius, -1.4, 0x656c6f],
        ] as Profile;
      const first = b.row(s, h, section(width / 2 - 0.1, r));
      const last = b.row(seat, seat.top, section(depth / 2 - 0.09, 0));
      b.strip(first, last, 4);
      b.faces.push(first, last, first + 3, first + 3, last, last + 3);
      s = { ...seat, m: s.m };
      h = s.top;
    }
    // A tag extending past a confirmed dry bearing represents approach
    // fill, not another cantilever. Fit the return to the slab footprint,
    // between the wing walls, down below the terrain.
    if (span.bearings) {
      const back = dir > 0 ? 0 : span.line[span.line.length - 1][2];
      const edge = width / 2 - 0.09;
      loft(b, at, [back, s.m], (f) => [
        [r - edge, -f.top - 0.38, 0x605e4c],
        [r - edge, -0.85, 0x938f7e],
        [r - edge, -0.46, 0x6d6c65],
        [r + edge, -0.46, 0x6d6c65],
        [r + edge, -0.85, 0x938f7e],
        [r + edge, -f.top - 0.38, 0x605e4c],
      ]);
    }
    b.post(
      s,
      -2.7,
      shift,
      dir * 0.64,
      depth + 0.46,
      2.8,
      h + 1.45,
      0x84877f,
      0xb1ada3,
    );
    b.post(
      s,
      h - 1.45,
      shift,
      dir * 0.64,
      depth + 0.74,
      3.24,
      1.19,
      0x858781,
      0xbfbeb6,
    );
    for (const hand of [-1, 1]) {
      b.post(
        s,
        -2.69,
        shift + hand * (depth * 0.5 + 0.01),
        -dir * 2.91,
        0.5,
        4.38,
        h + 2.05,
        0x888777,
        0xaaa89e,
      );
    }
  }
  let count = 0;
  for (let i = 0; i + 1 < seats.length; i++) {
    const m = seats[i];
    if (m < from || m > to) continue;
    const s = at(m),
      hi = s.top - apron(m);
    if (a && drop && m > a.start && m < a.end) {
      if (a.kind === "deck")
        column(b, s, r, s.top - drop(m) - 0.2, hi + 0.05, 5.67, 1.04, 0);
      continue;
    }
    const raised =
      a &&
      (a.kind === "langer" || a.kind === "nielsen") &&
      (Math.abs(m - a.start) < 1.5 || Math.abs(m - a.end) < 1.5);
    const d = span.supports[i],
      depth = d > 70 ? 3.36 : d > 46 ? 2.75 : 2.26;
    column(
      b,
      s,
      r,
      -3,
      hi,
      raised ? 4.6 : 3.8,
      depth,
      raised ? width + 1.7 : width * 0.77,
    );
    count++;
  }
  return count;
}

export function bridges(
  b: Details,
  steel: Details,
  slats: Pickets,
  samples: Station[],
  station: number,
  near: Iterable<Segment> = [],
  geo?: BufferGeometry,
  walls?: number[],
  height?: (x: number, z: number) => number,
) {
  const rail: RailWalls | undefined =
    walls && geo?.userData.walk && geo.userData.bridgeCount
      ? (span) =>
          samples.some((s) => s.onWalkway?.span.way === span.way)
            ? walls
            : undefined
      : undefined;
  const ranges = new Map<number, Interval>();
  for (const s of samples) {
    if (!s.span || s.m < station - 470 || s.m > station + 620) continue;
    const { span, m } = s.span,
      range = ranges.get(span.way);
    if (range) {
      range.from = Math.min(range.from, m);
      range.to = Math.max(range.to, m);
    } else ranges.set(span.way, { span, from: m, to: m });
    if (span.pair) (ranges.get(span.way)!.lane ??= []).push(s);
  }
  // If the trip begins or ends on a span, the street mesh beyond
  // that endpoint remains visible. Carry the girder, pavement support
  // and both parapets up to the same draw window, in span stationing.
  if (geo && samples.length && ranges.size) {
    for (const s of [samples[0], samples[samples.length - 1]]) {
      const point = s.span;
      if (!point) continue;
      const first = s.index === 0;
      if (!first && s.index !== geo.attributes.position.count / 2 - 1) continue;
      const r = ranges.get(point.span.way);
      if (!r) continue;
      const reach = first ? 470 + s.m - station : 620 + station - s.m;
      if (reach <= 0) continue;
      if (geo.userData.walk) r.walls = walls;
      if (first === point.along && point.m === r.from && r.from > 0)
        r.before = { limit: Math.max(r.from - reach, 0), tip: s };
      if (
        first !== point.along &&
        point.m === r.to &&
        r.to < point.span.line.at(-1)![2]
      )
        r.after = {
          limit: Math.min(r.to + reach, point.span.line.at(-1)![2]),
          tip: s,
        };
    }
  }
  // The public side-road batch also draws mapped bridges beyond the
  // trip. Use only its visible rows, coalesced by source way, and never
  // duplicate the railings or deck of the player's own bridge.
  const off = new Map<number, Interval>();
  for (const row of near) {
    const edge = row[7];
    if (!edge || ranges.has(edge.span.way) || row[0] > 10) continue;
    const { span, start, end } = edge;
    const r = off.get(span.way) ?? { span, from: Infinity, to: -Infinity };
    r.from = Math.min(r.from, start, end);
    r.to = Math.max(r.to, start, end);
    off.set(span.way, r);
  }
  const initialWalks = b.walkEnds.length;
  if (geo?.userData.landings && off.size)
    for (const s of samples)
      if (s.m >= station - 470 && s.m <= station + 620)
        joint(b, geo, s, off, height);
  if (
    height &&
    geo?.userData.walk &&
    (geo.userData.bridgeCount || geo.userData.landings)
  )
    walkBank(b, geo, samples, near, initialWalks, height);
  let count = 0;
  const all = new Map([...off, ...ranges]);
  for (const range of all.values()) {
    const { span } = range;
    const other = span.pair && all.get(span.pair.mate)?.span;
    if (other) {
      if (span.way < other.way)
        count += pairedDeck(b, steel, slats, span, other, off, ranges, rail);
    } else
      count += render(
        span,
        b,
        steel,
        slats,
        range,
        off.has(span.way),
        rail,
        geo,
      );
  }
  return count;
}
