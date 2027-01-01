import { BRIDGE, ONE_WAY, laneCount, laneOffset } from "../street-profile.ts";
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
export function walkingPositions(
  samples: Station[],
  planned?: Int8Array,
  missing = false,
) {
  let i = 0;
  while (i < samples.length) {
    const a = samples[i];
    if (a.width < 2.6) {
      a.offset = 0;
      i++;
      continue;
    }
    let vote = 0,
      onSpan = 0,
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
      const delta = weight(s.sideL) - weight(s.sideR);
      vote += delta;
      if (s.span) onSpan += delta;
    }
    // Commit to the recorded path on the bridge through this heading.
    // Don't introduce a crossing just because more of the approach loaded.
    const fallback = (onSpan || vote) < 0 ? -1 : 1;
    const local = missing && (onSpan || samples[j - 1].m - a.m <= 180);
    for (; i < j; i++) {
      const s = samples[i],
        side = local ? fallback : planned?.[s.index] || fallback,
        lip = side > 0 ? s.vergeL : s.vergeR;
      const centre = side > 0 ? s.walkL : s.walkR;
      const half = s.width * 0.5;
      const pavement = (side > 0 ? s.sideL : s.sideR) === 2;
      const room = Math.max(0, lip - walkingRoom(s) - 0.012);
      const target =
        centre === undefined ? Math.min(0.93, lip * 0.56) : centre - half;
      const inner = pavement && !s.span ? Math.min(0.54, room) : 0;
      s.offset = side * (half + Math.min(room, Math.max(inner, target)));
    }
  }
}

// At closely spaced turns the player looks through the next bend while
// the sweep normal still reflects the first one. Intersect the player's
// lateral ray with the actual edge polyline on both sides of the bend.
// Evaluate sub-steps too; the player interpolates its offset between pairs.
// Reserve half the pedestrian body and the edge of the curb. Bridge
// rails project inward from their outer line, even on an untagged shoulder.
const walkingRoom = (s: Station) => (s.bits & BRIDGE ? 0.51 : 0.305);

function fitView(
  samples: Station[],
  step: number,
  walk: boolean,
  look: number,
  at: (t: number) => Vector3,
  length: number,
) {
  const reach = Math.ceil(13 / step);
  // Same discrete wall boxes as the shared scenery. A panel is 2.6 m
  // long and its tangent is forward-looking. At a kink its inner face
  // can be closer than the continuous wall inferred from the road width.
  const panels = new Map<number, { p: Vector3; d: Vector3; gap: number }>();
  if (walk && samples.some((s) => (s.link?.kind ?? 0) > 10)) {
    const start = samples[0];
    for (
      let j = Math.floor(start.m / 2);
      j <= Math.ceil(samples[samples.length - 1].m / 2);
      j++
    ) {
      const m = j * 2;
      const s = samples[Math.round(m / step) - start.index];
      if (!s || (s.link?.kind ?? 0) <= 10) continue;
      const p = at(m / length),
        d = at((m + 2) / length)
          .sub(p)
          .normalize();
      if (d.lengthSq() > 0.5)
        panels.set(j, { p, d, gap: s.width * 0.5 + 0.68 });
    }
  }
  const edge = (s: Station, side: number, outer: boolean) =>
    side *
    Math.min(
      (s.halfStrip ?? Infinity) - (walk ? 0.32 : outer ? 0.04 : 0.85),
      0.5 * s.width +
        (walk
          ? (side > 0 ? s.vergeL : s.vergeR) - walkingRoom(s)
          : (s.apron ?? 0) - (outer ? 0 : 0.78)),
    );
  function limit(i: number, f: number) {
    const s = samples[i],
      q = samples[Math.min(samples.length - 1, i + 1)];
    const off = s.offset + (q.offset - s.offset) * f;
    if (Math.abs(off) < 0.1) return;
    const side = Math.sign(off);
    // On a tight corner use the actual sweep of the outer edge.
    // Measure the vehicle half-width along the camera's lateral ray.
    const outer = !walk && (s.apron !== undefined || q.apron !== undefined);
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
      r = edge(a, side, outer);
    let u = (a.x - p.x) * 69 + a.nx * r,
      v = (a.z - p.z) * 69 + a.nz * r;
    let safe = Math.abs(off);
    if (panels.size) {
      const mid = Math.round(t * length * 0.5);
      for (let j = mid - 3; j <= mid + 3; j++) {
        const face = panels.get(j);
        if (!face) continue;
        const dx = (p.x - face.p.x) * 69,
          dz = (p.z - face.p.z) * 69;
        const cross = x * face.d.z - z * face.d.x;
        if (Math.abs(cross) < 0.75) continue;
        const along = Math.abs(
          (dx + x * off * side) * face.d.x + (dz + z * off * side) * face.d.z,
        );
        if (along > 1.72) continue;
        const inside = (dx * face.d.z - dz * face.d.x) * side;
        const turn = Math.abs(x * face.d.x + z * face.d.z);
        const space = face.gap - inside - 0.32 - 0.27 * turn;
        safe = Math.min(safe, space / Math.abs(cross));
      }
    }
    for (let k = start + 1; k <= end; k++) {
      a = samples[k];
      r = edge(a, side, outer);
      const U = (a.x - p.x) * 69 + a.nx * r,
        V = (a.z - p.z) * 69 + a.nz * r;
      const dx = U - u,
        dz = V - v;
      const det = x * dz - z * dx;
      const m = (u * z - v * x) / det;
      if (m >= 0 && m <= 1) {
        const gap = (u * dz - v * dx) / det;
        if (gap > 0) safe = Math.min(safe, gap - (outer ? 0.84 : 0));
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
      if (Math.min(a.halfStrip ?? Infinity, q.halfStrip ?? Infinity) < 4.5) {
        for (let j = 1; j < 9; j++) limit(i, j / 9);
      } else {
        limit(i, 1 / 3);
        limit(i, 2 / 3);
      }
    }
  }
}

// Relax local changes in lateral speed without ever exceeding either
// the fitted pavement envelope or the inside-of-turn progression bound.
export function ease(samples: Station[], step: number, walk: boolean) {
  const limit = step * (walk ? 0.224 : 0.18);
  const turn = step * step * (walk ? 0.058 : 0.041);
  const q = Float64Array.from(samples, (s) =>
    walk ? Math.abs(s.offset) : s.offset,
  );
  if (walk)
    for (let i = 1; i < q.length; i++) {
      if (samples[i].offset * samples[i - 1].offset < 0) {
        q[i] = Math.min(q[i], limit * 0.5);
        q[i - 1] = Math.min(q[i - 1], limit * 0.5);
      }
    }
  // Sweep in both directions so the result is stable through a reversal.
  for (let k = 0; k < 8; k++) {
    for (const sign of [1, -1]) {
      for (
        let i = sign > 0 ? 1 : q.length - 2;
        i >= 0 && i < q.length;
        i += sign
      ) {
        q[i] = Math.min(q[i], q[i - sign] + limit);
        if (!i || i === q.length - 1) continue;
        const h = q[i - 1] - 2 * q[i] + q[i + 1];
        if (h > turn) {
          // Trim the higher neighbour first. Subtracting the same delta
          // from both sides of a one-sided bend propagates a new minimum
          // and can pull a walker into the middle of the carriageway.
          const cap =
            2 * q[i] + turn - Math.min(q[i - 1], q[i + 1], q[i] + turn * 0.5);
          q[i - 1] = Math.min(q[i - 1], cap);
          q[i + 1] = Math.min(q[i + 1], cap);
        } else if (h < -turn) q[i] += (h + turn) * 0.5;
      }
    }
  }
  for (let i = 1; i < q.length; i++) q[i] = Math.min(q[i], q[i - 1] + limit);
  for (let i = q.length - 2; i >= 0; i--)
    q[i] = Math.min(q[i], q[i + 1] + limit);
  for (let i = 0; i < q.length; i++)
    samples[i].offset = walk ? Math.sign(samples[i].offset) * q[i] : q[i];
}

export type Placement = {
  walk: boolean;
  look: number;
  traceLimits: Float32Array;
  rightLimits?: Float32Array;
};
export function limitPosition(
  samples: Station[],
  data: Placement,
  step: number,
  at: (t: number) => Vector3,
  length: number,
  clear?: () => (() => boolean) | undefined,
) {
  const fit = () => {
    fitView(samples, step, data.walk, data.look, at, length);
    for (const s of samples) {
      const left = s.offset >= 0;
      const bound = data.walk
        ? s.width < 2.6
          ? 0.32
          : s.width * 0.5 +
            Math.max(0, (left ? s.vergeL : s.vergeR) - walkingRoom(s))
        : Math.max(0, s.width / 2 + (s.apron ?? 0) - 0.85);
      const trace = left
        ? data.traceLimits
        : (data.rightLimits ?? data.traceLimits);
      s.offset =
        Math.sign(s.offset) *
        Math.min(bound, Math.abs(s.offset), trace[s.index]);
    }
  };
  fit();
  const trim = clear?.();
  if (clear && !data.walk && samples.some((s) => s.apron !== undefined)) fit();
  ease(samples, step, data.walk);
  if (trim)
    for (let n = 0; n < 3 && trim(); n++) ease(samples, step, data.walk);
  return trim;
}

// A sidewalk can widen outside a tunnel. Ease toward the inner edge
// of the narrow shoulder before the first lining panel, on either side.
// Clipping an unloaded verge must not transfer the walk to the far side.
export function passageWalk(samples: Station[], step: number) {
  if (!samples.some((s) => (s.link?.kind ?? 0) > 10)) return;
  const reach = Math.ceil(16 / step);
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if ((s.link?.kind ?? 0) <= 10) continue;
    const room = s.width * 0.5 + 0.13;
    s.offset = Math.sign(s.offset) * Math.min(room, Math.abs(s.offset));
    for (const dir of [-1, 1]) {
      if ((samples[i + dir]?.link?.kind ?? 0) > 10) continue;
      // The standard straight backing projects 1.3 m past the first
      // section. At a bend, allow for the inside corner and camera sway
      // before the transition, while retaining the same shoulder.
      const inner = samples[i - dir * 2],
        outer = samples[i + dir * 3];
      const turn =
        inner && outer
          ? (inner.dx * outer.dz - inner.dz * outer.dx) * Math.sign(s.offset)
          : 0;
      const inset = Math.max(0, Math.min(0.36, (turn - 0.12) * 1.27));
      s.offset =
        Math.sign(s.offset) * Math.min(Math.abs(s.offset), room - inset * 0.42);
      for (let k = 1; k <= reach; k++) {
        const q = samples[i + k * dir];
        if (!q || (q.link?.kind ?? 0) > 10 || q.dx * s.dx + q.dz * s.dz < 0.74)
          break;
        const bound =
          room +
          0.105 * Math.max(0, k * step - 2.5) -
          inset * Math.max(0, Math.min(1, 1.4 - (k * step) / 8));
        q.offset = Math.sign(q.offset) * Math.min(bound, Math.abs(q.offset));
      }
    }
  }
}
