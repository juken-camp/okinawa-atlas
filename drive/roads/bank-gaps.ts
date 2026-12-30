import { distanceSquared, type Graph, type Link } from "./network.ts";
import { BRIDGE } from "../street-profile.ts";
import type { Station } from "./openings.ts";

export type BankRun = [start: number, end: number, transition?: boolean];

export type BankContext = {
  graph: Graph;
  paths?: Graph;
  walls: number[][];
  sea?: (x: number, z: number) => number;
  under: Uint8Array;
};

export function wallAt(
  s: Pick<Station, "x" | "z">,
  radius: number,
  walls: number[][],
) {
  const span = radius / 69;
  for (const lines of walls)
    for (let k = 0; k < lines.length; k += 4) {
      const x = lines[k] - s.x,
        z = lines[k + 1] - s.z,
        X = lines[k + 2] - s.x,
        Z = lines[k + 3] - s.z;
      if (
        Math.min(x, X) > span ||
        Math.max(x, X) < -span ||
        Math.min(z, Z) > span ||
        Math.max(z, Z) < -span
      )
        continue;
      const u = X - x,
        v = Z - z;
      const t = Math.max(
        0,
        Math.min(1, -(x * u + z * v) / (u * u + v * v || 1)),
      );
      if ((x + t * u) ** 2 + (z + t * v) ** 2 < span * span) return true;
    }
  return false;
}

// A capped grade on a continuous hillside can run higher than a coarse
// valley sample. Require existing dry banks on both sides of that gap,
// a sustained change in elevation and a clear footprint all the way.
export function joinBanks(
  { graph, paths, walls, sea, under }: BankContext,
  samples: Station[],
  y: (s: Station) => number,
  soil: Float32Array,
  levels: number[],
  depth: (s: Station) => number,
  lift?: Float32Array,
) {
  const joined: BankRun[] = [];
  let previous = -1;
  function across(a: number, b: number) {
    const start = samples[a],
      end = samples[b];
    const length = end.m - start.m;
    if (length > 110) return;
    let left = a,
      right = b;
    // A short transition within a steep descent can have a gentler
    // grade than the road on either side. Require ten metres of existing
    // dry bank in each direction and the same slope direction on both sides.
    // A prior repair cannot serve as evidence for the next one.
    const rise = y(end) - y(start);
    if (Math.abs(rise) < 0.04 * length) {
      if (length > 16 || !rise) return;
      while (left > 0 && start.m - samples[left].m < 10) left--;
      while (right + 1 < samples.length && samples[right].m - end.m < 10)
        right++;
      const p = samples[left],
        q = samples[right],
        sign = Math.sign(rise);
      if (
        left < previous ||
        start.m - p.m < 10 ||
        q.m - end.m < 10 ||
        (y(start) - y(p)) * sign < 0.04 * (start.m - p.m) ||
        (y(q) - y(end)) * sign < 0.04 * (q.m - end.m) ||
        (y(q) - y(p)) * sign < 0.04 * (q.m - p.m)
      )
        return;
    }
    const own = new Set<Link>();
    for (let j = a; j >= 0 && start.m - samples[j].m < 16; j--) {
      const e = samples[j].link;
      if (e) own.add(e);
    }
    for (let j = b; j < samples.length && samples[j].m - end.m < 16; j++) {
      const e = samples[j].link;
      if (e) own.add(e);
    }
    const gaps: number[] = [];
    for (let j = left; j <= right; j++) {
      const s = samples[j],
        e = s.link;
      if (
        (left < a && (lift?.[j] || (j > left && s.m - samples[j - 1].m > 2))) ||
        ((j < a || j > b) && !(soil[j] >= 1.5)) ||
        !e ||
        e.a.links.length !== 2 ||
        e.b.links.length !== 2 ||
        e.kind >= 10 ||
        e.bits & BRIDGE ||
        e.structure ||
        e.fill ||
        e.detail?.layer ||
        s.span ||
        s.bankPath ||
        under[s.index] ||
        e.detail?.foot
      )
        return;
      // Never jump to a nearby way that happened to win the next
      // geometric match. The complete run must be one linked chain.
      if (j > left) {
        const p = samples[j - 1].link;
        if (
          p !== e &&
          p?.a !== e.a &&
          p?.a !== e.b &&
          p?.b !== e.a &&
          p?.b !== e.b
        )
          return;
      }
      own.add(e);
      if (j > a && j < b) {
        const d = depth(s);
        if (!(d >= 3)) return;
        gaps.push(d);
      }
    }
    const near = new Set<Link>();
    for (let j = left; j <= right; j++) {
      const s = samples[j];
      // Deep banks use the full 3.8 metre toe. Include a metre of
      // clearance for the ground between successive cross-sections.
      const radius = s.width / 2 + Math.max(s.vergeL, s.vergeR) + 4.8;
      if (
        (sea?.(s.x, s.z) ?? -Infinity) > -radius - 3.5 ||
        wallAt(s, radius, walls)
      )
        return;
      if (j > left) {
        const p = samples[j - 1];
        if (Math.hypot(p.nx - s.nx, p.nz - s.nz) * radius >= s.m - p.m) return;
      }
      // A second turn of the same road is in own too. It must
      // remain free when a switchback doubles back under the bank.
      for (let k = left; k < j && s.m - samples[k].m > radius * 2; k++) {
        const p = samples[k];
        if (
          ((s.x - p.x) * 69) ** 2 + ((s.z - p.z) * 69) ** 2 <
          (radius + p.width * 0.5) ** 2
        )
          return;
      }
      near.clear();
      for (const d of [-radius, 0, radius]) {
        const p = { x: s.x + (s.nx * d) / 69, z: s.z + (s.nz * d) / 69 };
        graph.nearby(p, near);
        paths?.nearby(p, near);
      }
      for (const e of near)
        if (
          !own.has(e) &&
          distanceSquared(s.x, s.z, e) < (radius + e.width * 0.5) ** 2
        )
          return;
    }
    if (left < a) {
      // Taper into just the contiguous part of the adjacent bank
      // that already reaches the full 3.8 metre toe on both sides.
      let first = a,
        last = b;
      while (first > left && soil[first - 1] >= 2.5) first--;
      while (last < right && soil[last + 1] >= 2.5) last++;
      // Adjacent short gaps can share part of the same approach.
      // Let each taper meet the existing bank before the other starts.
      const prior = joined.at(-1);
      if (prior?.[2] && prior[1] > first) {
        const middle = (prior[1] + first) / 2;
        prior[1] = Math.floor(middle);
        first = Math.ceil(middle);
      }
      joined.push([first, last, true]);
    } else joined.push([a, b]);
    previous = b;
    for (let i = a + 1; i < b; i++) levels[i] = soil[i] = gaps[i - a - 1];
  }
  for (let k = 1; k < samples.length; k++) {
    if (soil[k - 1] < 3 || soil[k] || levels[k]) continue;
    const a = k - 1;
    while (k < samples.length && !soil[k] && !levels[k]) k++;
    if (k < samples.length && soil[k] >= 3) across(a, k);
  }
  return joined;
}
