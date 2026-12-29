import { BRIDGE } from "../street-profile.ts";
import type { Link } from "./network.ts";

type Sample = (x: number, z: number) => number;

// Only an upper road with a confirmed crossing reaches this test.
// A long bridge can cross more than one bank. Keep independent wet
// stretches, ignoring the first and last isolated shoreline sample.
export function waterIntervals(e: Link, shore: Sample, height: Sample) {
  const out: { m: number; span: number }[] = [];
  if (!(e.bits & BRIDGE) || e.structure || e.fill || (e.detail?.layer ?? 0) < 1)
    return out;
  // Same stations as the transverse rows of the girder. Preserve high
  // islands and uncertain landings in the source elevation model.
  const n = Math.ceil(e.metres / 7.2);
  let first = -1;
  for (let i = 0; i <= n; i++) {
    const m = (i * e.metres) / n;
    const x = e.a.x + (e.dx * m) / 69,
      z = e.a.z + (e.dz * m) / 69;
    const wet = shore(x, z) > 0.25 && height(x, z) * 69 < 2.5;
    if (wet && first < 0) first = m;
    if (first < 0 || (wet && i < n)) continue;
    const last = wet ? m : m - e.metres / n;
    if (last - first >= 7.2)
      out.push({ m: (first + last) / 2, span: (last - first) / 2 });
    first = -1;
  }
  return out;
}

// Suppress the inner parapet where a ramp forks on the water. Require
// an actual shared node and two outward arms on the same level. The
// outer parapet of a narrow arm can also start inside the wider deck.
export function openWaterForks(
  spans: Set<Link>,
  openings: Map<Link, Uint8Array>,
) {
  for (const e of spans) {
    const mask = openings.get(e);
    if (!mask) continue;
    const n = mask.length - 1;
    for (const node of [e.a, e.b]) {
      if (node.links.length < 3) continue;
      const from = node === e.a;
      for (const q of node.links) {
        const sign = node === q.a ? 1 : -1;
        if (
          q === e ||
          !spans.has(q) ||
          e.detail?.layer !== q.detail?.layer ||
          sign * (from ? 1 : -1) * (e.dx * q.dx + e.dz * q.dz) < 0.68
        )
          continue;
        const cross = sign * (q.dx * e.dz - q.dz * e.dx);
        if (Math.abs(cross) < 1e-5) continue;
        const step = (Math.abs(cross) * e.metres) / n;
        const rows = Math.ceil(((e.width + q.width) * 0.5 + 0.3) / step);
        const inside = (q.width - e.width) * 0.5 + 0.3;
        const both = inside > 0 ? Math.ceil(inside / step) : -1;
        for (let j = 0; j <= Math.min(rows, n); j++)
          mask[from ? j : n - j] |= j <= both ? 3 : cross > 0 ? 1 : 2;
      }
    }
  }
}
