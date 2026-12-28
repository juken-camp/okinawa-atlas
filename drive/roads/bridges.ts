import type { Details, SectionPoint } from "./details.ts";
import type { Pickets } from "./pickets.ts";
import type { Station } from "./openings.ts";
import { levelAt, type Span } from "./spans.ts";
import { raisedArch } from "./steel.ts";

type Frame = SectionPoint & { m: number; top: number };
export type Alignment = (m: number) => Frame;
type Profile = [number, number, number][];

// The exact same horizontal and vertical datum in both directions,
// including when the route covers only the middle of the structure.
function alignment(span: Span): Alignment {
  const { line } = span;
  return (m) => {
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
      b.strip(last, index, n);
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

function render(
  span: Span,
  b: Details,
  steel: Details,
  slats: Pickets,
  from: number,
  to: number,
) {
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
  let start = 0;
  for (const d of span.supports) {
    const n = Math.ceil(d / 9);
    for (let k = 0; k < n; k++) knots.push(start + (d * k) / n);
    start += d;
    seats.push(start);
  }
  knots.push(start);
  const apron = (m: number) => {
    if (a && m >= a.start - 1.5 && m <= a.end + 1.5)
      return a.kind === "deck" ? 1.78 : 1.5;
    const k = seats.findIndex((p) => p >= m);
    const d = span.supports[k],
      t = k < 0 ? 0.5 : (seats[k] - m) / d;
    if (k < 0) return 1.6;
    const girder = Math.min(4.1, Math.max(1.46, d * 0.043));
    return girder + 0.24 * (2 * t - 1) ** 4;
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
  if (boundaries.length > 1)
    loft(b, at, boundaries, (s) => {
      const y = -apron(s.m);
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
  // Even a trip starting exactly on the first expansion joint must have
  // something beneath the end of the deck. Bury the foot below terrain.
  for (const dir of [1, -1]) {
    if (dir > 0 ? from > 5 : to < start - 5) continue;
    const s = at(dir > 0 ? 0 : start),
      h = s.top;
    b.post(
      s,
      -2.7,
      r,
      dir * 0.64,
      width + 0.46,
      2.8,
      h + 1.45,
      0x84877f,
      0xb1ada3,
    );
    b.post(
      s,
      h - 1.45,
      r,
      dir * 0.64,
      width + 0.74,
      3.24,
      1.19,
      0x858781,
      0xbfbeb6,
    );
    for (const hand of [-1, 1]) {
      b.post(
        s,
        -2.69,
        r + hand * (width * 0.5 + 0.01),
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
) {
  const ranges = new Map<number, { span: Span; from: number; to: number }>();
  for (const s of samples) {
    if (!s.span || s.m < station - 470 || s.m > station + 620) continue;
    const { span, m } = s.span,
      range = ranges.get(span.way);
    if (range) {
      range.from = Math.min(range.from, m);
      range.to = Math.max(range.to, m);
    } else ranges.set(span.way, { span, from: m, to: m });
  }
  let count = 0;
  for (const { span, from, to } of ranges.values())
    count += render(span, b, steel, slats, from, to);
  return count;
}
