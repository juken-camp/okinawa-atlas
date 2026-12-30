import { BRIDGE, NO_WALK, SIDEWALK, UNPAVED } from "../street-profile.ts";
import type { Station } from "./openings.ts";
import { AREA } from "./width.ts";

// The guide follows only the tightest part of a return. A cubic eases
// from zero with zero slope. At the 1.25 m cap it moves by at most 0.782 m.
// Keep the vertex expression in road.ts and its station derivative in step.
export const guideBend = (edge = 0) => 0.4 * edge * edge * edge;

// A single Float32 can hold a 0..1250 mm return and a signed
// slope in steps of 1/1024. The largest code is below 2^23.
// Include the pair leaving the return even when the new width is 0.
export function returnCode(s: Station, prev: Station, step: number) {
  if (!(s.fillet || prev.fillet) || !(step > 0)) return 0;
  const width = (q: Station) => Math.max(q.shoulderL ?? 0, q.fillet ?? 0);
  const delta = (width(prev) - width(s)) / step;
  const slope = Math.max(-2047, Math.min(2047, Math.round(1024 * delta)));
  return Math.round((s.fillet ?? 0) * 1000) + 2048 * (2048 + slope);
}

// A car follows the left lane. At a sharp left turn the rotating section
// cuts both arms obliquely. Use their actual headings even where the
// mapped raised footway ends and a flush channel continues around the T.
// Keep the through width, outer verge, signal distances and eye fixed.
export function fillets(samples: Station[], step: number, source: Uint8Array) {
  const reach = Math.ceil(10.5 / step);
  function eligible(j: number) {
    const s = samples[j];
    if (!s?.link || s.link.kind < 5 || s.link.kind > 9) return false;
    return (
      !s.link.detail?.layer &&
      !s.span &&
      !s.median &&
      !s.pavedGap &&
      !samples[j - 2]?.span &&
      !samples[j - 1]?.span &&
      !samples[j + 1]?.span &&
      !samples[j + 2]?.span &&
      s.paveL > 0 &&
      (s.sideL === 0 || s.sideL === 2) &&
      s.left < 0.03 &&
      s.width >= 4.2 &&
      s.offset > 0.7 &&
      !(s.bits & (BRIDGE | NO_WALK | UNPAVED)) &&
      !(source[s.index] & AREA)
    );
  }
  for (let i = 1; i < samples.length; i++) {
    const p = samples[i - 1],
      q = samples[i],
      a = p.link,
      b = q.link;
    if (!a || !b || a === b || Math.max(p.right, q.right) < 0.6) continue;
    const v = p.forward ? a.b : a.a;
    if (v.links.length !== 3 || v !== (q.forward ? b.a : b.b)) continue;
    const sign = p.forward === q.forward ? 1 : -1;
    if ((a.dz * b.dx - a.dx * b.dz) * sign < 0.91) continue;
    if (p.sideL !== 2 && q.sideL !== 2) continue;
    if (!eligible(i - 1) || !eligible(i)) continue;
    for (const direction of [-1, 1]) {
      for (let k = 0; k < reach; k++) {
        const j = direction < 0 ? i - k - 1 : i + k,
          s = samples[j];
        if (!eligible(j) || !s.link || s.link !== (direction < 0 ? a : b))
          break;
        const half = s.width / 2;
        const cosine = Math.abs(s.link.dx * s.nz - s.link.dz * s.nx);
        // Correct the oblique width including the 30 cm drain. Never
        // consume a narrow walk or carry the blue line over the edge.
        const edge = Math.min(
          (half + 0.3) * (1 / Math.max(0.62, cosine) - 1),
          1.25,
          s.vergeL - 1.15,
          (s.walkL ?? Infinity) - half - 0.42,
          (s.halfStrip ?? 8.4) - half - 0.1,
        );
        if (edge > 0.01 && guideBend(edge) < half - s.offset - 0.45)
          s.fillet = Math.floor(edge * 1000) / 1000;
      }
    }
  }
}

// Match the guide tangents u-kN and v+kN across a skewed return.
// Supply a short fourth-power correction, centred on the knot. Its
// value there is -k/4. Keep out of the inner gutter and the median.
function tangent(
  p: Station | undefined,
  s: Station | undefined,
  q: Station | undefined,
) {
  if (!p?.fillet || !s?.fillet || !q?.fillet) return 0;
  const a = p.offset + guideBend(p.fillet),
    b = s.offset + guideBend(s.fillet),
    c = q.offset + guideBend(q.fillet);
  const x = 69 * (s.x - p.x) + s.nx * b - p.nx * a,
    z = 69 * (s.z - p.z) + s.nz * b - p.nz * a;
  const u = 69 * (q.x - s.x) + q.nx * c - s.nx * b,
    v = 69 * (q.z - s.z) + q.nz * c - s.nz * b;
  const cross = x * v - z * u,
    dot = x * u + z * v,
    den = (x + u) * s.nz - (z + v) * s.nx;
  if (
    dot <= 0.05 ||
    Math.abs(cross) < 0.025 * dot ||
    Math.abs(den) < 0.6 ||
    Math.min(x * x + z * z, u * u + v * v) < 0.24
  )
    return 0;
  const cap = Math.max(
    0,
    Math.min(
      80,
      Math.floor(512 * Math.min(b - 0.45, s.width * 0.5 - b - 0.45)),
    ),
  );
  return Math.max(-cap, Math.min(cap, Math.round((128 * cross) / den)));
}

export function returnGuide(samples: Station[], i: number) {
  const a = tangent(samples[i - 2], samples[i - 1], samples[i]),
    b = tangent(samples[i - 1], samples[i], samples[i + 1]);
  return a || b ? -2048 - ((a + 128) * 256 + b + 128) : 0;
}

// A mapped raised kerb has its own physical front face. Match that
// chord exactly and only ease the adjacent flush channel inside the
// interval. An inferred shoulder never displaces a mapped sidewalk.
function flush(s: Station) {
  return !s.sideL && !(s.bits & SIDEWALK);
}
const drainWidth = (s: Station) =>
  s.width * 0.5 + Math.max(s.shoulderL ?? 0, s.fillet ?? 0);

function drainHandle(
  p: Station | undefined,
  s: Station,
  q: Station | undefined,
  start: boolean,
) {
  if (!p?.fillet || !s.fillet || !q?.fillet) return 0;
  const a = drainWidth(p),
    b = drainWidth(s),
    c = drainWidth(q);
  const x = 69 * (s.x - p.x) + s.nx * b - p.nx * a,
    z = 69 * (s.z - p.z) + s.nz * b - p.nz * a;
  const u = 69 * (q.x - s.x) + q.nx * c - s.nx * b,
    v = 69 * (q.z - s.z) + q.nz * c - s.nz * b;
  const cross = x * v - z * u,
    dot = x * u + z * v;
  // Match the cross products of the incoming and outgoing tangents.
  // At a raised segment the handle on that side is constrained to zero.
  const before = x * s.nz - z * s.nx,
    after = u * s.nz - v * s.nx;
  const den =
    start && !flush(p) && !flush(s)
      ? before
      : !start && !flush(s) && !flush(q)
        ? after
        : before + after;
  if (
    dot <= 0.05 ||
    Math.abs(cross) < 0.025 * dot ||
    Math.abs(den) < 0.35 ||
    Math.min(x * x + z * z, u * u + v * v) < 0.24
  )
    return 0;
  const spare = Math.max(0, s.fillet - (s.shoulderL ?? 0));
  return Math.max(
    -Math.min(104, Math.floor(512 * spare)),
    Math.min(104, Math.round((-128 * cross) / den)),
  );
}

export function returnChannel(samples: Station[], i: number) {
  const p = samples[i - 1],
    q = samples[i];
  if (!p?.fillet || !q?.fillet || (!flush(p) && !flush(q))) return 0;
  const a = drainHandle(samples[i - 2], p, q, true),
    b = drainHandle(p, q, samples[i + 1], false);
  // The curve is t(1-t) times the interpolation between the two
  // handles. Endpoints do not move. At most 20.32 cm between stations.
  return a || b ? -2048 - ((a + 128) * 256 + b + 128) : 0;
}
