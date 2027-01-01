import { onSill } from "./skew-seat.ts";
import { BRIDGE } from "../street-profile.ts";
import type { Details, SectionPoint } from "./details.ts";
import type { Pickets } from "./pickets.ts";
import type { Station } from "./openings.ts";
import { simplifyRails } from "./chords.ts";
import { gradeSlopes, type Slopes } from "./bank-slope.ts";
import { joinBanks, type BankContext } from "./bank-gaps.ts";

type Row = [number, number, number][];
type Height = (s: Station) => number;
const radius = (s: Station, side: number) =>
  s.width * 0.5 + (side > 0 ? s.vergeL : s.vergeR);
const path = (s: Station, side: number) => (side > 0 ? s.sideL : s.sideR) === 2;
const live = (s: Station) =>
  !s.onWalkway && !!(s.bits & BRIDGE) && (s.link?.kind ?? 0) < 10;

// Continuous concrete upstand and chamfered rails. The reference line is
// the *outside* of the path/shoulder, never a fixed distance from a lane.
function rail(outer: number, side: number, walk: boolean, cap: number) {
  const edge = outer - 0.065,
    r = edge + 0.15;
  const section: Row = [
    [edge, -0.39, 0x5a6060],
    [edge, 0.014, 0x58595a],
    [edge, 0.212, 0xb8b4ac],
    [edge + 0.035, 0.251, 0xe1ded6],
    [edge + 0.276, 0.251, 0xc9c6bb],
    [edge + 0.305, 0.222, 0xbebcaf],
    [edge + 0.305, 0.014, 0x93958e],
    [edge + 0.305, -0.39, 0x8e928f],
  ];
  const beam = (h: number, d: number, w: number, center: number) => {
    section.push(
      [center - w, h - d, 0x68757b],
      [center - w, h + d * 0.45, 0xb9c4c6],
      [center - w * 0.65, h + d, 0xe3e9e6],
      [center + w * 0.6, h + d, 0xdbe6e5],
      [center + w, h + d * 0.46, 0xbfc6c9],
      [center + w, h - d, 0x708185],
    );
  };
  if (walk) {
    beam(0.33, 0.032, 0.035, r);
    beam(1.185, 0.05, 0.06, r);
  } else {
    // Two stiffened horizontal members on the traffic side.
    beam(0.54, 0.107, 0.052, r - 0.086);
    beam(0.825, 0.083, 0.052, r - 0.086);
    beam(1.05, 0.052, 0.068, r);
  }
  for (const point of section) {
    point[0] *= side;
    point[1] += cap;
  }
  return section;
}

export function upright(
  b: Details,
  s: SectionPoint,
  r: number,
  m: number,
  h: number,
  walk: boolean,
  i: number,
) {
  b.post(
    s,
    h + 0.235,
    r,
    m,
    0.105,
    walk ? 0.087 : 0.128,
    walk ? 0.92 : 0.826,
    0x67777e,
    0xb3bec1,
  );
  b.post(s, h + 0.243, r, m, 0.189, 0.215, 0.048, 0x525e64, 0x8a9497);
  if (!walk && i % 4 === 0) {
    b.post(s, h + 1.098, r, m, 0.065, 0.078, 0.085, 0x7d8586, 0xa5a6a1);
    b.post(s, h + 1.137, r, m, 0.118, 0.05, 0.09, 0xcb812a, 0xf4c35c);
  }
}
export function railSection(
  b: Details,
  pickets: Pickets,
  s: SectionPoint & Pick<Station, "m" | "span">,
  height: number,
  side: number,
  r: number,
  walk: boolean,
  previous: number,
  start: boolean,
  end: boolean,
) {
  const cap = walk ? 0.12 : 0;
  const section = rail(r, side, walk, cap);
  const at = b.row(s, height, section);
  const shape = walk ? [8, 6, 6] : [8, 6, 6, 6];
  for (let part = 0, k = 0; part < shape.length; k += shape[part++]) {
    const n = shape[part];
    if (!start) b.strip(previous + k, at + k, n);
    if (!start && part) {
      const p = previous + k,
        q = at + k;
      b.faces.push(p, q, p + n - 1, p + n - 1, q, q + n - 1);
    }
    if (start || end) b.cap(at + k, n);
  }
  if (walk)
    pickets.edge(s, b.ox, b.oz, height + cap, side * (r + 0.085), start);

  return at;
}
function posts(
  b: Details,
  s: Station,
  q: Station,
  y: Height,
  side: number,
  walk: boolean,
) {
  const a = s.span?.m ?? s.m,
    d = (q.span?.m ?? q.m) - a;
  if (Math.abs(d) < 0.0001 || Math.abs(d) > 5) return;
  const phase = walk ? 2 : 2.5;
  // Treat each interval as half open in the same geographic direction.
  const first = Math.ceil(Math.min(a, a + d) / phase),
    last = Math.ceil(Math.max(a, a + d) / phase);
  for (let i = first; i < last; i++) {
    const t = (i * phase - a) / d;
    const r = (radius(s, side) * (1 - t) + radius(q, side) * t + 0.085) * side;
    const m = (q.m - s.m) * t;
    const h = y(s) * (1 - t) + y(q) * t + (walk ? 0.12 : 0);
    upright(b, s, r, m, h, walk, i);
  }
}

function railing(
  b: Details,
  pickets: Pickets,
  samples: Station[],
  a: number,
  end: number,
  y: Height,
  side: number,
  walls: number[],
) {
  let l = a;
  while (l < end) {
    const walk = path(samples[l], side);
    let h = l + 1;
    while (h < end && path(samples[h], side) === walk) h++;
    const knots = simplifyRails(samples, l, h, (s) => [
      radius(s, side) * side,
      0,
      y(s),
    ]);
    let previous = 0;
    for (let j = 0; j < knots.length; j++) {
      const s = samples[knots[j]],
        r = radius(s, side);
      const at = railSection(
        b,
        pickets,
        s,
        y(s),
        side,
        r,
        walk,
        previous,
        j === 0,
        j === knots.length - 1,
      );
      if (j) {
        const p = samples[knots[j - 1]];
        const d = side * (radius(p, side) - 0.065),
          q = side * (r - 0.065);
        walls.push(
          p.x + (p.nx * d) / 69,
          p.z + (p.nz * d) / 69,
          s.x + (s.nx * q) / 69,
          s.z + (s.nz * q) / 69,
        );
      }
      previous = at;
    }
    for (let i = l; i < h; i++)
      posts(b, samples[i], samples[i + 1], y, side, walk);
    l = h;
  }
}

// Carry a slab under the entire swept width, including the alpha feather
// of the road surface. On dry approaches, return the fill into the DEM.
// Keep the water below the bridge itself at its actual elevation.
function foundation(b: Details, s: Station, y: number, fill: number) {
  const l = radius(s, 1),
    r = radius(s, -1);
  // A dedicated path bed already carries the full walking surface
  // and both sides of the embankment. Keep the generic support inside
  // that slab, including the fallback when detail tiles are absent.
  const ledge = s.bankPath && Math.abs(s.width - 2) < 0.01 ? -0.075 : 0.19;
  const depth = fill ? fill + 0.52 : 0.57;
  const toe = fill ? Math.min(5.6, depth * 0.72) : -0.22;
  return b.row(s, y, [
    [-r - toe, -depth, 0x51574f],
    [-r - ledge, -0.32, 0x7e817a],
    [-r - ledge, -0.084, 0x79786f],
    [-r + 0.15, -0.084, 0x5a5c59],
    [l - 0.15, -0.084, 0x5a5c59],
    [l + ledge, -0.084, 0x79786f],
    [l + ledge, -0.32, 0x7e817a],
    [l + toe, -depth, 0x51574f],
  ]);
}

// A level cross section on a hillside can have topsoil immediately
// below the centre line and daylight below the downhill shoulder. Do
// not change the DEM (water, buildings and other roads share it).
type Ground = (x: number, z: number) => number;
function reach(drop: number, lift: number) {
  return Math.max(
    Math.min(3.8, drop * 1.58 + 0.32),
    lift ? Math.min(5.6, (lift + 0.52) * 0.72) : 0,
  );
}
function earthwork(
  s: Station,
  level: number,
  height: Ground,
  lift: number,
  bounded = false,
) {
  if (
    !s.link ||
    s.link.kind >= 10 ||
    s.link.detail?.layer ||
    s.span ||
    s.bits & BRIDGE
  )
    return 0;
  const ground = (d: number) =>
    69 * height(s.x + s.nx * (d / 69), s.z + s.nz * (d / 69));
  const middle = ground(0);
  const base = Math.min(
    middle,
    ground(-radius(s, -1) - 0.19),
    ground(radius(s, 1) + 0.19),
  );
  const drop = level - base;
  // Require dry land under the width of the formation. A large
  // elevation discrepancy can indicate a missing structure.
  const extended = lift || drop >= 3.5;
  if (extended && (s.link.structure || s.link.fill || s.bankPath)) return 0;
  const threshold = extended ? 1.5 : 0.12;
  if (base <= threshold || drop <= 0) return 0;
  // A cross slope can exceed the ordinary limit at one verge long
  // before the centre could clear another road. Do not cut a hole
  // through an otherwise continuous dry approach at that threshold.
  if (!lift && (level - middle >= 4 || drop >= 5.5)) {
    if (!bounded || level - middle < 3 || drop > 12) return 0;
  }
  const run = reach(drop, lift);
  // Probe both toes too, leaving the shore at its original level.
  if (
    Math.min(ground(-radius(s, -1) - run), ground(radius(s, 1) + run)) <=
    threshold
  )
    return 0;
  return drop;
}

function bank(
  b: Details,
  s: Station,
  y: number,
  drop: number,
  height: Ground,
  lift: number,
  slopes?: Slopes,
) {
  // Roll off the lip into graded gravel, not the concrete side of a
  // bridge. Vary the toe on the two sides to return to solid ground.
  const l = radius(s, 1),
    r = radius(s, -1);
  const run = reach(drop, lift);
  function depth(d: number) {
    const h = height(s.x + s.nx * (d / 69), s.z + s.nz * (d / 69)) * 69;
    return Math.max(0.56, y - h + 0.34);
  }
  const lip = drop > 0.65 ? -0.016 : -0.024;
  const ledge = lift ? 0.19 : 0.022;
  const knee = lift ? Math.min(5.6, (lift + 0.52) * 0.72) : run * 0.43;
  const bend = (d: number) =>
    lift ? Math.min(lift + 0.52, d - 0.04) : d * 0.39;
  const left = slopes?.left,
    right = slopes?.right;
  const a = depth(-r - (right?.run ?? run)),
    c = depth(l + (left?.run ?? run));
  const row = b.row(s, y, [
    [-r - (right?.run ?? run), -a, 0x656143],
    [-r - (right?.knee ?? knee), -bend(a), 0x867e64],
    [-r - (right?.ledge ?? ledge), right?.lip ?? lip, 0x514d44],
    [-r + 0.16, -0.084, 0x534e44],
    [l - 0.16, -0.084, 0x534e44],
    [l + (left?.ledge ?? ledge), left?.lip ?? lip, 0x514d44],
    [l + (left?.knee ?? knee), -bend(c), 0x867e64],
    [l + (left?.run ?? run), -c, 0x656143],
  ]);
  b.banks.push(row);
  return row;
}

export function structures(
  b: Details,
  slats: Pickets,
  samples: Station[],
  y: Height,
  initial: ((t: number) => number) | undefined,
  length: number,
  station: number,
  walls: number[],
  height: Ground,
  land?: BankContext,
) {
  let support = 0;
  const soil = new Float32Array(samples.length);
  const lift = new Float32Array(samples.length);
  const levels = samples.map((s, i) => {
    if (live(s) || s.onWalkway || onSill(s)) return 0;
    const level = y(s);
    const rise = initial ? Math.max(0, level - 69 * initial(s.m / length)) : 0;
    if (rise > 0.04) lift[i] = rise;
    const depth = earthwork(s, level, height, lift[i]);
    // The grade correction is measured from an already smoothed
    // profile. Its foot can be metres above the ground on a bend.
    if (lift[i] && depth < rise + 0.42) return rise;
    soil[i] = depth;
    return depth > 0.38 ? depth : 0;
  });
  let slopes: Map<number, Slopes> | undefined;
  if (land) {
    const gaps = joinBanks(
      land,
      samples,
      y,
      soil,
      levels,
      (s) => earthwork(s, y(s), height, 0, true),
      lift,
    );
    if (gaps.length) slopes = gradeSlopes(land, samples, soil, gaps, height, y);
  }
  const canFill = (i: number) =>
    !!samples[i] &&
    (live(samples[i]) || onSill(samples[i]) || levels[i] > 0.04);
  // Include a tie-in sample on both sides. Preserve every approach
  // station; the cross-section of the earthwork can change quickly.
  const adjacent = (i: number, q: number) =>
    canFill(q) && (soil[i] > 0 || !soil[q]);
  const base = (i: number) =>
    !!samples[i] &&
    samples[i].m >= station - 475 &&
    samples[i].m <= station + 630 &&
    (canFill(i) || adjacent(i, i - 1) || adjacent(i, i + 1));
  let i = 0;
  while (i < samples.length) {
    if (!base(i) || !base(i + 1)) {
      i++;
      continue;
    }
    let previous = -1;
    function add(k: number) {
      const s = samples[k];
      const at =
        soil[k] > 0
          ? bank(b, s, y(s), soil[k], height, lift[k], slopes?.get(k))
          : foundation(b, s, y(s), levels[k]);
      if (previous >= 0) {
        b.strip(previous, at, 8);
        b.faces.push(previous, at, previous + 7, previous + 7, at, at + 7);
        support++;
      } else b.cap(at, 8);
      previous = at;
    }
    while (i < samples.length && base(i)) {
      if (!live(samples[i])) {
        add(i++);
        continue;
      }
      const a = i++;
      while (i < samples.length && base(i) && live(samples[i])) i++;
      for (const j of simplifyRails(samples, a, i - 1, (s) => [
        radius(s, 1),
        -radius(s, -1),
        y(s),
      ]))
        add(j);
    }
    if (previous >= 0) b.cap(previous, 8);
  }
  i = 0;
  const on = (s: Station) =>
    live(s) && s.m >= station - 255 && s.m <= station + 320;
  while (i < samples.length) {
    const a = i;
    if (!on(samples[i])) {
      i++;
      continue;
    }
    while (
      i + 1 < samples.length &&
      on(samples[i + 1]) &&
      samples[i].dx * samples[i + 1].dx + samples[i].dz * samples[i + 1].dz >
        0.64
    )
      i++;
    if (i > a) {
      for (const side of [-1, 1]) {
        const bit = side > 0 ? 1 : 2;
        let begin = a;
        for (let j = a; j <= i + 1; j++) {
          if (j <= i && !((samples[j].bridgeOpening ?? 0) & bit)) continue;
          if (j - begin >= 2)
            railing(b, slats, samples, begin, j - 1, y, side, walls);
          begin = j + 1;
        }
      }
    }
    i++;
  }
  return support;
}
