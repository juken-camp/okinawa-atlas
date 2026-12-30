import { BRIDGE, NO_WALK, UNPAVED } from "../street-profile.ts";
import { AREA } from "./width.ts";
import type { Graph } from "./network.ts";
import type { wallLimits } from "./facades.ts";
import type { Station } from "./openings.ts";

// A supported sidewalk tapers too early when the rotating sweep stops
// intersecting the straight path at a T. Fill only the re-entrant part of
// the inside edge, between the two verges. This is a paved return, not a
// continuing elevated walkway, a new turn, or an extension of the lane.
export function roundTurns(
  samples: Station[],
  src: Uint8Array,
  step: number,
  graph: Graph,
  limits: ReturnType<typeof wallLimits>,
) {
  let count = 0;
  for (let i = 1; i < samples.length; i++) {
    const p = samples[i - 1],
      q = samples[i],
      a = p.link,
      b = q.link;
    if (!a || !b || a === b) continue;
    const v = p.forward ? a.b : a.a;
    if (v !== (q.forward ? b.a : b.b) || v.links.length < 3) continue;
    const orientation = p.forward === q.forward ? 1 : -1;
    const dot = (a.dx * b.dx + a.dz * b.dz) * orientation;
    if (dot > 0.71 || dot < -0.45) continue;
    const side = Math.sign((a.dz * b.dx - a.dx * b.dz) * orientation);
    const left = side > 0;
    const lip = left ? "vergeL" : "vergeR";
    const reach = Math.ceil((Math.max(a.width, b.width) * 0.5 + 0.85) / step);
    const lo = i - reach,
      hi = i + reach - 1;
    if (lo < 0 || hi >= samples.length) continue;
    const rows = samples.slice(lo, hi + 1);
    if (
      !rows.some((s) => (left ? s.right : s.left) > 0.5) ||
      rows.some(
        (s) =>
          !s.link ||
          s.link.kind > 9 ||
          s.link.detail?.layer ||
          s.span ||
          s.median ||
          s.pavedGap ||
          s.width < 3.1 ||
          s.bits & (NO_WALK | BRIDGE | UNPAVED) ||
          src[s.index] & AREA ||
          (left ? s.left : s.right) > 0.03 ||
          ![0, 2].includes(left ? s.sideL : s.sideR),
      )
    )
      continue;
    const approach = samples.slice(Math.max(0, lo - 3), hi + 4);
    if (!approach.some((s) => (left ? s.walkL : s.walkR) !== undefined))
      continue;
    const A = rows[0],
      B = rows[rows.length - 1];
    const r = (s: Station) => s.width * 0.5 + s[lip];
    const x = A.x * 69 + A.nx * side * r(A),
      z = A.z * 69 + A.nz * side * r(A);
    const dx = B.x * 69 + B.nx * side * r(B) - x,
      dz = B.z * 69 + B.nz * side * r(B) - z;
    const length = Math.hypot(dx, dz);
    if (length < 1.2 || length > 13.5) continue;
    const raised = rows.map((s) => s[lip]);
    for (let j = lo + 1; j < hi; j++) {
      const s = samples[j],
        D = s.nx * dz - s.nz * dx;
      if (Math.abs(D) < 0.26 * length) continue;
      const u = x - 69 * s.x,
        v = z - 69 * s.z;
      const f = (u * s.nz - v * s.nx) / D;
      if (f <= 0 || f >= 1) continue;
      const wall = limits?.[left ? "left" : "right"][j] ?? Infinity;
      const target = Math.min(
        ((u * dz - v * dx) * side) / D,
        (s.halfStrip ?? 8.4) - 0.08,
        r(s) + 2.1,
        wall - 0.12,
      );
      if (target <= r(s)) continue;
      // Do not cross another lane to reach a parallel sidewalk.
      let blocked = false;
      for (const [e, d] of graph.parallels(s, s.nx, s.nz, 9)) {
        if (e !== s.link && d * side > 1.15 && d * side < target + 0.25) {
          blocked = true;
          break;
        }
      }
      if (!blocked) raised[j - lo] = target - s.width * 0.5;
    }
    // The per-metre gradient in stationChange is normalised. Keep it
    // representable. Never pull the original verge in at a fixed anchor.
    for (const sign of [-1, 1]) {
      for (
        let k = sign > 0 ? 1 : raised.length - 2;
        k >= 0 && k < raised.length;
        k += sign
      )
        raised[k] = Math.max(
          rows[k][lip],
          Math.min(raised[k], raised[k - sign] + step * 0.79),
        );
    }
    for (let j = lo + 1; j < hi; j++) {
      if (raised[j - lo] <= samples[j][lip]) continue;
      samples[j][lip] = raised[j - lo];
      count++;
    }
  }
  return count;
}

// On a bend the ribbon normal can point through the corner before the
// centreline turns. Keep the inferred kerb at the intended perpendicular
// half-width by using a little of the verge as a paved shoulder. Do not
// move the route, the outer outline, the opening or the oncoming lane.
export function cornerShoulder(
  rows: readonly Station[],
  i: number,
  source: number,
  onDeck: number,
) {
  const s = rows[i];
  // A deck and a corner interpolate shoulder widths with opposite signs.
  // Leave the line-inset ramp and both neighbours of any span untouched,
  // including bridges without a recorded pair of lanes.
  if (onDeck || rows[i - 1]?.span || rows[i + 1]?.span) return false;
  const left = s.right > 0.6 && s.left < 0.034;
  if (!left && !(s.left > 0.6 && s.right < 0.034)) return false;
  if (
    !s.link ||
    s.link.kind > 9 ||
    s.link.detail?.layer ||
    s.span ||
    s.median ||
    s.pavedGap ||
    s.width < 3.1 ||
    source & AREA ||
    s.bits & (BRIDGE | NO_WALK | UNPAVED) ||
    (left ? s.sideL : s.sideR) !== 2 ||
    !(left ? s.paveL : s.paveR)
  )
    return false;
  const half = s.width * 0.5;
  const cosine = Math.abs(s.dx * s.nz - s.dz * s.nx);
  const skew = half * (1 / Math.max(0.5, cosine) - 1);
  const verge = left ? s.vergeL : s.vergeR;
  let shoulder =
    0.25 * Math.min(2, Math.round(4 * skew), Math.floor(4 * (verge - 1.15)));
  if (shoulder <= 0) return false;
  const path = left ? s.walkL : s.walkR;
  if (path !== undefined && path - half < shoulder + 0.42) return false;
  // A chord across the junction averages the two arms. Keep an existing
  // quarter metre return if the corresponding link needs no more, or
  // if its full projected shoulder would consume the footway.
  if (
    shoulder === 0.25 &&
    verge >= 1.15 + 0.5 &&
    (path === undefined || path - half >= 0.5 + 0.42) &&
    Math.abs(s.dx * s.link.dx + s.dz * s.link.dz) > 0.9
  ) {
    const align = Math.abs(s.link.dx * s.nz - s.link.dz * s.nx);
    if (Math.round(4 * half * (1 / Math.max(0.5, align) - 1)) >= 2)
      shoulder = 0.5;
  }
  if (left) s.shoulderL = shoulder;
  else s.shoulderR = shoulder;
  return true;
}
