import type { BufferAttribute } from "three";
import links from "./span-footways.json" with { type: "json" };
import type { Station } from "./openings.ts";
import type { Landing } from "./landings.ts";
import type { Span } from "./spans.ts";

// The walk graph and the vehicle deck have independent centre lines. Do
// not extend the road match radius. Use only mapped, surveyed pairs and
// require the exact stationing and section used to register each path.
export function footway(span: Span): Pick<Span, "line"> | undefined {
  const walk = links.find((w) => w.road === span.way);
  if (
    !walk ||
    span.section.length !== walk.section.length ||
    span.bearings ||
    walk.axis.length !== span.line.length ||
    walk.section.some((r, i) => r !== span.section[i]) ||
    walk.axis.some((r, i) => r.some((z, j) => z !== span.line[i][j]))
  )
    return;
  return { line: walk.line as Span["line"] };
}

// Keep the dry link on the same mapped pavement as a through trip.
// The open path comes from walkLanding, bounded by the first fork.
export function approachTurns(span: Span, end: number, d: number) {
  const link = links.find((w) => w.road === span.way);
  const line = (d > 24 ? link?.wings : link?.ends)?.[end ? 1 : 0];
  if (!line || d <= 8) return [];
  const out = end ? 1 : -1;
  const points = [];
  for (let j = line.length - 2; j > 0; j--) {
    const [x, z, m] = line[j];
    // Extremely short returns near either end can fold the apron.
    if (m < 2 || m > d - 1.2) continue;
    const [a, b] = line[j - 1],
      [u, v] = line[j + 1];
    const before = Math.hypot(x - a, z - b),
      after = Math.hypot(u - x, v - z);
    const dx = (x - a) / before + (u - x) / after,
      dz = (z - b) / before + (v - z) / after;
    const norm = Math.hypot(dx, dz);
    if (!norm) continue;
    const scale = out / norm;
    points.push({ x: x / 128, z: z / 128, nx: dz * scale, nz: -dx * scale, m });
  }
  return points;
}

// Recognise the unique mapped approach to the verified sidewalk.
// A trip ending before it needs the profile, not fictitious deck
// stations or a bridge section across the landward street.
export function walkLanding(
  p: BufferAttribute,
  span: Span,
  path: Pick<Span, "line">,
  index: number,
  step: number,
): Landing | undefined {
  const link = links.find((w) => w.road === span.way);
  if (!link || p.count < 6) return;
  const x = (i: number) => (p.getX(i * 2) + p.getX(i * 2 + 1)) * 64;
  const z = (i: number) => (p.getZ(i * 2) + p.getZ(i * 2 + 1)) * 64;
  for (const [side, arm] of link.ends.entries()) {
    let line = arm;
    if (line.length < 2) continue;
    const station = (i: number, fraction = 1) => {
      const a0 = x(index),
        b0 = z(index);
      let low = Infinity,
        distance = 0;
      const u = a0 + fraction * (x(i) - a0),
        v = b0 + fraction * (z(i) - b0);
      for (let j = 1; j < line.length; j++) {
        const [a, b, m] = line[j - 1],
          [X, Z, M] = line[j],
          dx = X - a,
          dz = Z - b;
        // A verified deck hit can straddle the first bend. Retain
        // its measured station only when the dry samples also match.
        const limit = i === index && j === 1 && m === 0 ? -step / (M - m) : 0;
        const t = Math.max(
          limit,
          Math.min(1, ((u - a) * dx + (v - b) * dz) / (dx * dx + dz * dz)),
        );
        const gap = (Math.hypot(u - a - t * dx, v - b - t * dz) * 69) / 128;
        if (gap < low) {
          low = gap;
          distance = m + t * (M - m);
        }
      }
      // Scale the lateral tolerance down with the verified length
      // beside a fork. A crossing chord cannot establish direction.
      const limit =
        i === index
          ? 0.05
          : fraction < 1
            ? Math.min(0.05, 0.08 * step * fraction)
            : 0.18;
      if (low <= limit) return distance;
    };
    let d = station(index);
    if (d === undefined || d > 24) {
      // Preserve short matches. A second 24 m of approach needs a
      // full observation beyond the tip on the very same dry arm.
      // Leave the remaining landward rows for the bank return.
      line = link.wings?.[side];
      if (!line || line.length < 2) continue;
      d = station(index);
      if (
        d === undefined ||
        d <= 24 ||
        d > 48.05 ||
        line[line.length - 1][2] - d < step
      )
        continue;
    }
    const run = line[line.length - 1][2] - d;
    // Stay beyond the 5 cm endpoint tolerance on this side of
    // the fork. Never extend the surface through the next junction.
    if (run < 0.06) continue;
    const count = Math.min(run >= step * 2 ? 2 : 1, p.count / 2 - 1);
    let j = 1;
    for (; j <= count; j++) {
      // Do not use an observation beyond the first mapped fork.
      const fraction = Math.min(1, run / step);
      const m = station(index ? index - j : j, fraction);
      const distance = step * j * fraction;
      if (
        m === undefined ||
        Math.abs(m - d - distance) > Math.min(0.18, 0.2 * distance)
      )
        break;
    }
    if (j > count)
      return {
        span,
        path,
        m: side ? span.line[span.line.length - 1][2] : 0,
        along: !!side === (index === 0),
        walkDistance: d,
      };
  }
}

// A route ending just over a bearing may have only one station
// inside the deck. Require two more on the same narrow tangent, with
// a genuine trip endpoint on the inside, within float precision.
// The approach observations do not extend the physical bridge.
export function shortApproach(
  p: BufferAttribute,
  path: Pick<Span, "line">,
  far: boolean,
  tip: number,
  step: number,
) {
  const line = path.line;
  const [x, z] = line[far ? line.length - 1 : 0];
  const [u, v] = line[far ? line.length - 2 : 1];
  const n = Math.hypot(u - x, v - z),
    dx = (u - x) / n,
    dz = (v - z) / n;
  let last = 0;
  for (let j = 0; j <= 2; j++) {
    const i = 2 * (tip === 0 ? j : tip - j);
    const a = 69 * ((p.getX(i) + p.getX(i + 1)) * 0.5 - x / 128);
    const b = 69 * ((p.getZ(i) + p.getZ(i + 1)) * 0.5 - z / 128);
    const d = a * dx + b * dz;
    if (
      Math.abs(a * dz - b * dx) > (j ? 0.18 : 0.05) ||
      (j ? last - d < step * 0.93 : d < 0.02)
    )
      return false;
    last = d;
  }
  return true;
}

// A mapped footway may run off centre within the registered sidewalk.
// Keep the guiding centre on its own graph unless the curb or rail is
// too close. Only vary the paving limits, not the outside of the deck.
export function fitWalk(samples: Station[]) {
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    fitSection(s, samples[i - 1], samples[i + 1]);
    if (!s.onWalkway) continue;
    // The five-sample position filter straddles the abutment. Preserve
    // the inset there by easing on the narrow aligned approach. Leave
    // its pavement and grade intact, and stop at a fork or a corner.
    for (const sign of [-1, 1]) {
      const middle = samples[i + sign];
      if (!middle || middle.onWalkway) continue;
      // The physical deck may outlast the separately mapped sidewalk.
      // Where another sample is still inside, carry its paving envelope
      // over the remainder of the final quad too.
      const p = s.onWalkway;
      const line = p.span.line;
      const reach = p.along === sign > 0 ? line[line.length - 1][2] - p.m : p.m;
      const next = samples[i + sign * 2];
      if (
        reach > Math.abs(middle.m - s.m) &&
        middle.width < 2.6 &&
        !middle.span &&
        !middle.bankPath &&
        next &&
        !next.onWalkway &&
        !next.bankPath &&
        s.dx * middle.dx + s.dz * middle.dz > 0.98
      )
        fitSection(next, s);
      carryInset(samples, i, sign, s.offset);
    }
  }
}

function carryInset(
  samples: Station[],
  i: number,
  sign: number,
  offset: number,
) {
  if (!offset) return;
  const s = samples[i];
  for (let k = 1; k <= 3; k++) {
    const q = samples[i + sign * k];
    if (
      !q ||
      q.width >= 2.6 ||
      q.span ||
      q.onWalkway ||
      q.bankPath ||
      q.dx * s.dx + q.dz * s.dz < 0.98
    )
      break;
    q.offset = offset;
  }
}

// A dry endpoint can still lie on the registered slab when the
// mapped footway ends a little early. Clear the same rail as a
// through trip while retaining the actual route width and flags.
export function landingInset(samples: Station[], i: number, tip?: Landing) {
  const s = samples[i];
  if (
    !tip?.path ||
    (tip.walkDistance ?? 0) >= 0 ||
    s.width >= 2.6 ||
    s.span ||
    s.bankPath
  )
    return;
  const probe = { ...s, offset: 0, onWalkway: tip };
  fitSection(probe);
  if (!probe.offset) return;
  s.offset = probe.offset;
  carryInset(samples, i, i ? -1 : 1, s.offset);
}

function fitSection(s: Station, prev?: Station, next?: Station) {
  let p = s.onWalkway;
  if (!p) {
    // The exterior edge of the last quad must still match the deck.
    // Carry only its paving envelope one sample onto an aligned approach.
    if (s.width >= 2.6 || s.span) return;
    const q = prev?.onWalkway ? prev : next;
    if (!q?.onWalkway || s.dx * q.dx + s.dz * q.dz < 0.98) return;
    p = q.onWalkway;
  }
  const { line, section } = p.span;
  let i = 1;
  while (i + 1 < line.length && p.m > line[i][2]) i++;
  const [x, z] = line[i - 1],
    [X, Z] = line[i];
  const [road, l, r, L, R] = section;
  const dx = X - x,
    dz = Z - z;
  const side =
    (((s.x * 128 - x) * dz - (s.z * 128 - z) * dx) * 69) /
    (128 * Math.hypot(dx, dz));
  const inner = Math.abs(side) - road / 2 - (side > 0 ? l : r);
  const outer = (side > 0 ? L : R) - inner;
  const left = side > 0 ? p.along : !p.along;
  const half = Math.min(1, inner, outer);
  if (half < 0.16) return;
  s.width = 2 * half;
  s.vergeL = (left ? outer : inner) - half;
  s.vergeR = (left ? inner : outer) - half;
  if (!s.onWalkway) return;
  // Leave at least 45 cm to the wall plus lateral sway and the
  // concrete upstand, within the ordinary offset limit for a path.
  const inset = Math.max(0.57 - inner, Math.min(0, outer - 0.57));
  s.offset = (left ? 1 : -1) * Math.max(-0.32, Math.min(0.32, inset));
}
