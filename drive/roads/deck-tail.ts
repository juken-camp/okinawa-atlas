import { kerbProfile } from "./pavement.ts";
import type { Details, SectionPoint } from "./details.ts";
import type { Alignment } from "./bridges.ts";
import { railSection, upright } from "./parapets.ts";
import type { Pickets } from "./pickets.ts";
import { alignment, type Span } from "./spans.ts";
import { MathUtils } from "three";
import type { Station } from "./openings.ts";

// A routed polyline can differ laterally from the survey grid. Carry
// that residual only over the next few metres of the *same* structure.
// The ribbon, bearings and registered source rows stay put.
export function tailShift(end: Station) {
  const { span, m, along } = end.span!;
  const actual = alignment(span)(m);
  const dx = end.x - actual.x,
    dz = end.z - actual.z;
  const room =
    (end.index === 0) === along ? m : span.line[span.line.length - 1][2] - m;
  const reach = Math.min(22, room);
  return {
    span,
    m,
    dx,
    dz,
    weight: (s: number) =>
      reach > 0
        ? 1 -
          MathUtils.smoothstep(Math.abs(s - m), Math.min(4, reach * 0.3), reach)
        : 0,
  };
}
export function tailAxis(tip: Station, at: Alignment): Alignment {
  const shift = tailShift(tip);
  return (m) => {
    const p = at(m),
      w = shift.weight(m);
    p.x += shift.dx * w;
    p.z += shift.dz * w;
    return p;
  };
}

type Sample = ReturnType<Alignment>;

// Both rims and grade of a segment must stay on the same chord.
// Use engineering stationing, including at irregular map vertices.
function outline(frames: Sample[], radius: number) {
  const points = [frames[0]];
  for (let i = 1; i < frames.length; ) {
    const a = points[points.length - 1];
    let stop = i;
    for (let k = i + 1; k < frames.length; k++) {
      const b = frames[k];
      if (b.m - a.m > 46) break;
      let match = true;
      for (let j = i; j < k; j++) {
        const s = frames[j],
          f = (s.m - a.m) / (b.m - a.m);
        const gap = (v: keyof Sample) => s[v] - a[v] - f * (b[v] - a[v]);
        if (
          Math.abs(gap("top")) > 0.009 ||
          69 * Math.hypot(gap("x"), gap("z")) +
            radius * Math.hypot(gap("nx"), gap("nz")) >
            0.018
        ) {
          match = false;
          break;
        }
      }
      if (!match) break;
      stop = k;
    }
    points.push(frames[stop]);
    i = stop + 1;
  }
  return points;
}

// Far uprights keep their pitch and full height. With less projected
// area they use two double-sided faces, including for a side view.
function distant(
  b: Details,
  s: SectionPoint,
  r: number,
  y: number,
  walk: boolean,
) {
  const h = y + 0.235,
    top = h + (walk ? 0.92 : 0.826),
    depth = walk ? 0.0435 : 0.064;
  const face = (w: number, d: number) =>
    b.row(
      s,
      h,
      [
        [r + w, 0, 0x67777e],
        [r + w, top - h, 0xb3bec1],
      ],
      d,
    );
  b.strip(face(0, -depth), face(0, depth), 2);
  b.strip(face(-0.0525, 0), face(0.0525, 0), 2);
}

export function deckTail(
  b: Details,
  slats: Pickets,
  span: Span,
  at: Alignment,
  knots: number[],
  end: Station,
  walls?: number[],
) {
  if (knots.length < 2 || !end.span) return;
  const { m, along } = end.span;
  const [w, l, r, p, q] = span.section;
  const frames = knots.map(at);
  const origin = frames[knots[0] === m ? 0 : frames.length - 1];
  // Start at the last actual cross-section, in the deck orientation.
  origin.x = end.x;
  origin.z = end.z;
  origin.nx = along ? end.nx : -end.nx;
  origin.nz = along ? end.nz : -end.nz;
  const rows = outline(frames, w * 0.5 + Math.max(l + p, r + q) + 0.25);
  for (const side of [1, -1]) {
    const road = w * 0.5,
      inner = road + (side > 0 ? l : r);
    const path = side > 0 ? p : q;
    const rim = inner + path;
    let prev = 0,
      prevRail = 0;
    for (const [i, s] of rows.entries()) {
      // The pavement on the branch already reaches the kerb or
      // parapet. Only the raised path needs a separate top surface.
      if (path) {
        const first = b.row(s, s.top, [
          ...kerbProfile(side, inner, 0.128, 0.12),
          [side * (inner + 0.136), 0.095, 0x777871],
          [side * (inner + 0.136), 0.12, 0x999991],
          [side * (inner + 0.181), 0.12, 0xb0ad9e],
          [side * rim, 0.12, 0x9f9b8a],
          [side * rim, -0.32, 0x5c5b50],
        ]);
        const station = end.m + (s.m - m) * (along ? 1 : -1);
        b.kerbs.push(first, station);
        b.walks.push(first + 6, station, path - 0.136, 24);
        if (i) {
          b.strip(prev, first, 6);
          b.strip(prev + 6, first + 6, 5);
        }
        prev = first;
      }
      if (i && walls) {
        const p = rows[i - 1],
          r = (side * (rim - 0.065)) / 69;
        walls.push(
          p.x + p.nx * r,
          p.z + p.nz * r,
          s.x + s.nx * r,
          s.z + s.nz * r,
        );
      }
      prevRail = railSection(
        b,
        slats,
        s,
        s.top,
        side,
        rim,
        !!path,
        prevRail,
        i === 0,
        i === rows.length - 1,
      );
    }
    const pitch = path ? 2 : 2.5;
    for (
      let i = Math.ceil(rows[0].m / pitch);
      i * pitch < rows[rows.length - 1].m;
      i++
    ) {
      const s = at(i * pitch),
        edge = side * (rim + 0.085),
        y = s.top + (path ? 0.12 : 0);
      if (Math.abs(s.m - m) < 54) upright(b, s, edge, 0, y, !!path, i);
      else distant(b, s, edge, y, !!path);
    }
  }
}
