import type { BufferAttribute } from "three";
import links from "./span-footways.json" with { type: "json" };
import type { Station } from "./openings.ts";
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
      if (!s.offset) continue;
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
        q.offset = s.offset;
      }
    }
  }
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
