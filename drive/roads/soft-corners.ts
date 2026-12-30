import { BRIDGE, ONE_WAY, UNPAVED } from "../street-profile.ts";
import type { Station } from "./openings.ts";
import type { wallLimits } from "./facades.ts";
import { ROAD_CLASS } from "./width.ts";

function linked(a: Station, b: Station) {
  const e = a.link,
    f = b.link;
  if (!e || !f) return false;
  if (e === f) return true;
  const tip = a.forward ? e.b : e.a;
  return tip.links.length === 2 && tip === (b.forward ? f.a : f.b);
}

// At a knot let u and v be the incoming and outgoing edge vectors.
// We want u - kN and v + kN to point the same way without moving
// any station. A short pulse in the fragment shader supplies ±k.
function slope(p: Station, s: Station, q: Station, side: number) {
  const offset = (a: Station) =>
    side
      ? side * (a.width * 0.5 + (side < 0 ? a.vergeR : a.vergeL) - 0.08)
      : a.offset;
  const a = offset(p),
    b = offset(s),
    c = offset(q);
  const x = 69 * (s.x - p.x) + s.nx * b - p.nx * a,
    z = 69 * (s.z - p.z) + s.nz * b - p.nz * a,
    u = 69 * (q.x - s.x) + q.nx * c - s.nx * b,
    v = 69 * (q.z - s.z) + q.nz * c - s.nz * b;
  const cross = x * v - z * u,
    dot = x * u + z * v;
  const den = ((x + u) * s.nz - (z + v) * s.nx) * (side || 1);
  if (
    dot <= 0 ||
    Math.abs(cross) < 0.105 * dot ||
    Math.abs(den) < 0.6 ||
    x * x + z * z < 0.6 ||
    u * u + v * v < 0.6
  )
    return 0;
  const cap = side
    ? 7
    : Math.max(
        0,
        Math.min(
          7,
          Math.floor(
            32 * Math.min(s.offset - 0.02, s.width * 0.5 - s.offset - 0.5),
          ),
        ),
      );
  return Math.max(-cap, Math.min(cap, Math.round((-8 * cross) / den)));
}

export function softCorners(
  rows: Station[],
  source: Uint8Array,
  limits: ReturnType<typeof wallLimits>,
) {
  let codes: Uint16Array | undefined;
  function plain(i: number) {
    const s = rows[i],
      e = s.link;
    return (
      e?.kind === 3 &&
      source[s.index] === ROAD_CLASS &&
      !(s.bits & (BRIDGE | ONE_WAY | UNPAVED)) &&
      !e.detail?.paint &&
      !e.detail?.layer &&
      !e.structure &&
      !e.fill &&
      !s.span &&
      !s.bankPath &&
      !s.fillet &&
      !s.narrowed &&
      !s.left &&
      !s.right &&
      !s.median &&
      !s.opposite &&
      s.walkL === undefined &&
      s.walkR === undefined &&
      (s.halfStrip ?? 8.4) >= s.width * 0.5 + Math.max(s.vergeL, s.vergeR) &&
      !s.pavedGap &&
      !s.sideL &&
      !s.sideR &&
      !s.paveL &&
      !s.paveR &&
      !s.shoulderL &&
      !s.shoulderR &&
      s.apron === undefined &&
      s.width >= 3 &&
      s.width <= 3.6 &&
      (!limits ||
        (limits.left[i] > s.width * 0.5 + s.vergeL + 0.3 &&
          limits.right[i] > s.width * 0.5 + s.vergeR + 0.3))
    );
  }
  for (let i = 1; i + 1 < rows.length; i++) {
    if (!plain(i) || !plain(i - 1) || !plain(i + 1)) continue;
    const p = rows[i - 1],
      s = rows[i],
      q = rows[i + 1];
    if (!linked(p, s) || !linked(s, q)) continue;
    const right = slope(p, s, q, -1),
      left = slope(p, s, q, 1),
      guide = slope(p, s, q, 0);
    if (!(right || left || guide)) continue;
    codes ??= new Uint16Array(rows.length);
    codes[i] = 0x888 + right + 16 * left + 256 * guide;
  }
  return codes;
}

// Two 12-bit knots fit exactly in one Float32. A negative multiple
// of 2048 leaves the existing positive kerb code and its low bits free.
export function cornerCode(codes: Uint16Array | undefined, i: number) {
  if (!codes || (!codes[i - 1] && !codes[i])) return 0;
  return -2048 * ((codes[i - 1] || 0x888) * 4096 + (codes[i] || 0x888));
}
