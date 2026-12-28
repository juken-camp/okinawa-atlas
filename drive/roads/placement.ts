import { ONE_WAY, laneCount, laneOffset } from "../street-profile.ts";
import type { Vector3 } from "three";
import type { Station } from "./openings.ts";
import { margin, pavingType, sideTypes } from "./width.ts";

export function verges(s: Station) {
  const { link: e, forward, width, bits } = s;
  const [r, l] = sideTypes(e, forward);
  const slabs = e?.detail?.slabs ?? 0;
  const a = slabs & 3,
    b = slabs >> 2;
  const under = (e?.kind ?? 0) > 10;
  s.sideR = r;
  s.sideL = l;
  s.vergeR = margin(width, bits, r, under);
  s.vergeL = margin(width, bits, l, under);
  s.paveR = under ? 0 : pavingType(r, bits, forward ? b : a, width);
  s.paveL = under ? 0 : pavingType(l, bits, forward ? a : b, width);
}

export function flow(s: Station) {
  const d = s.link?.detail;
  if (s.bits & ONE_WAY) return s.forward !== !!d?.reverse ? 8 : -8;
  const n = laneCount(s.bits);
  if (!d?.forward || d.forward >= n) return 0;
  return s.forward ? d.forward : n - d.forward;
}

export function carPosition(s: Station) {
  const n = laneCount(s.bits),
    f = flow(s);
  if (n > 2 && f > 0 && f < n)
    return s.width * (0.5 - (Math.floor(f / 2) + 0.5) / n);
  return laneOffset(s.width, s.bits);
}

// Select a consistent verge through a street, including untagged fragments.
// Never jump back and forth across the road on a change in tag coverage.
// Explicit separate paths run down their own centre, in either direction.
export function walkingPositions(samples: Station[]) {
  let i = 0;
  while (i < samples.length) {
    const a = samples[i];
    if (a.width < 2.6) {
      a.offset = 0;
      i++;
      continue;
    }
    let vote = 0,
      j = i;
    for (; j < samples.length; j++) {
      const s = samples[j];
      if (s.width < 2.6) break;
      if (
        j > i + 1 &&
        s.dx * samples[j - 2].dx + s.dz * samples[j - 2].dz < 0.55
      )
        break;
      const weight = (kind: number) =>
        kind === 2 ? 4 : kind === 4 ? 2 : kind === 1 ? -2 : 0;
      vote += weight(s.sideL) - weight(s.sideR);
    }
    const side = vote < 0 ? -1 : 1;
    for (; i < j; i++) {
      const s = samples[i],
        lip = side > 0 ? s.vergeL : s.vergeR;
      s.offset = side * (s.width * 0.5 + Math.min(0.93, lip * 0.56));
    }
  }
}

// At closely spaced turns the player looks through the next bend while
// the sweep normal still reflects the first one. Intersect the player's
// lateral ray with the actual edge polyline on both sides of the bend.
// Evaluate sub-steps too; the player interpolates its offset between pairs.
function fitView(
  samples: Station[],
  step: number,
  walk: boolean,
  look: number,
  at: (t: number) => Vector3,
  length: number,
) {
  const reach = Math.ceil(13 / step);
  const edge = (s: Station, side: number) =>
    side *
    (0.5 * s.width + (walk ? (side > 0 ? s.vergeL : s.vergeR) - 0.145 : -0.78));
  function limit(i: number, f: number) {
    const s = samples[i],
      q = samples[Math.min(samples.length - 1, i + 1)];
    const off = s.offset + (q.offset - s.offset) * f;
    if (Math.abs(off) < 0.1) return;
    const side = Math.sign(off);
    const t = (s.m + (q.m - s.m) * f) / length;
    const p = at(t),
      d = at(Math.min(1, t + look))
        .sub(at(Math.max(0, t - look * 0.55)))
        .normalize();
    const x = side * d.z,
      z = -side * d.x;
    const start = Math.max(0, i - reach),
      end = Math.min(samples.length - 1, i + reach);
    let a = samples[start],
      r = edge(a, side);
    let u = (a.x - p.x) * 69 + a.nx * r,
      v = (a.z - p.z) * 69 + a.nz * r;
    let safe = Math.abs(off);
    for (let k = start + 1; k <= end; k++) {
      a = samples[k];
      r = edge(a, side);
      const U = (a.x - p.x) * 69 + a.nx * r,
        V = (a.z - p.z) * 69 + a.nz * r;
      const dx = U - u,
        dz = V - v;
      const det = x * dz - z * dx;
      const m = (u * z - v * x) / det;
      if (m >= 0 && m <= 1) {
        const gap = (u * dz - v * dx) / det;
        if (gap > 0) safe = Math.min(safe, gap);
      }
      u = U;
      v = V;
    }
    if (safe >= Math.abs(off)) return;
    const clamp = (p: Station) =>
      (p.offset =
        Math.sign(p.offset) *
        Math.min(Math.abs(p.offset), Math.max(0, safe - 0.035)));
    clamp(s);
    if (f) clamp(q);
  }
  for (let i = 0; i < samples.length; i++) {
    const a = samples[i];
    if (Math.abs(a.offset) < 0.1) continue;
    const q = samples[Math.min(samples.length - 1, i + 1)];
    // Straight sections with a matching normal are handled by the direct
    // width bound below. Subdivision is needed only in a turn/transition.
    const b = samples[Math.max(0, i - 4)],
      c = samples[Math.min(samples.length - 1, i + 5)];
    if (
      a.dx * a.nz - a.dz * a.nx < -0.9995 &&
      b.dx * c.dx + b.dz * c.dz > 0.999 &&
      Math.abs(a.width - q.width) < 0.08 &&
      Math.abs(a.offset - q.offset) < 0.04
    )
      continue;
    limit(i, 0);
    if (i + 1 < samples.length) {
      limit(i, 1 / 3);
      limit(i, 2 / 3);
    }
  }
}

export function limitPosition(
  samples: Station[],
  data: Record<string, any>,
  step: number,
  at: (t: number) => Vector3,
  length: number,
) {
  fitView(samples, step, data.walk, data.look, at, length);
  const limit = step * (data.walk ? 0.32 : 0.19);
  for (const s of samples) {
    const left = s.offset >= 0;
    const bound = data.walk
      ? s.width < 2.6
        ? 0.32
        : s.width * 0.5 + Math.max(0, (left ? s.vergeL : s.vergeR) - 0.14)
      : Math.max(0, s.width / 2 - 0.85);
    const trace = left
      ? data.traceLimits
      : (data.rightLimits ?? data.traceLimits);
    s.offset =
      Math.sign(s.offset) * Math.min(bound, Math.abs(s.offset), trace[s.index]);
  }
  // Limit the magnitude, not the signed value, so that a negative offset
  // cannot spill into a narrow adjacent path while approaching a crossing.
  for (const sign of [1, -1]) {
    for (
      let i = sign > 0 ? 1 : samples.length - 2;
      i >= 0 && i < samples.length;
      i += sign
    ) {
      const s = samples[i],
        q = samples[i - sign];
      if (s.offset * q.offset < 0) {
        q.offset =
          Math.sign(q.offset) * Math.min(Math.abs(q.offset), limit / 2);
        s.offset =
          Math.sign(s.offset) * Math.min(Math.abs(s.offset), limit / 2);
      }
      s.offset =
        Math.sign(s.offset) *
        Math.min(Math.abs(s.offset), Math.abs(q.offset) + limit);
    }
  }
}
