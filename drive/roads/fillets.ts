import { BRIDGE, NO_WALK, UNPAVED } from "../street-profile.ts";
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
