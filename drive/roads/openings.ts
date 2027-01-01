import type { Located } from "./spans.ts";
import { approaches, type Crossing } from "./approaches.ts";
import type { Vector3 } from "three";
import { BRIDGE } from "../street-profile.ts";
import {
  otherEnd,
  type Graph,
  type Node,
  type Link,
  type Point,
} from "./network.ts";

export type Station = Point & {
  index: number;
  m: number;
  dx: number;
  dz: number;
  nx: number;
  nz: number;
  link?: Link;
  bits: number;
  width: number;
  left: number;
  right: number;
  offset: number;
  apron?: number;
  bridgeOpening?: number;
  halfStrip?: number;
  narrowed?: boolean;
  span?: Located;
  onWalkway?: Located;
  bankPath?: { station: number; rate: number };
  fillet?: number;
  shoulderL?: number;
  shoulderR?: number;
  median?: { side: number; inner: number; outer: number };
  opposite?: { link: Link; offset: number };
  pavedGap?: { side: number; inner: number; outer: number };
  forward: boolean;
  vergeR: number;
  vergeL: number;
  sideR: number;
  walkL?: number;
  walkR?: number;
  beyondL?: number;
  beyondR?: number;
  sideL: number;
  paveR: number;
  paveL: number;
};

type Hit = { index: number; m: number; d2: number };
const dist = (a: Point, b: Point) =>
  ((a.x - b.x) ** 2 + (a.z - b.z) ** 2) * 69 ** 2;

const projectionReach = 0.06;
const runSize = 16;

// Controls are collected across the whole surrounding street graph.
// project first tests the start of a leg against a square. Skip runs
// only if all those starts would fail. Keep the original tie order.
function controlBounds(samples: Station[]) {
  const runs = [];
  for (let i = 0; i + 1 < samples.length; i += runSize) {
    const end = Math.min(i + runSize, samples.length - 1);
    let x = Infinity,
      z = Infinity,
      X = -Infinity,
      Z = -Infinity;
    for (let j = i; j < end; j++) {
      const p = samples[j];
      x = Math.min(x, p.x);
      z = Math.min(z, p.z);
      X = Math.max(X, p.x);
      Z = Math.max(Z, p.z);
    }
    runs.push({ x, z, X, Z });
  }
  return runs;
}

// Project to the local polyline, not just the nearest sample or the first
// station that entered a search circle.
function project(
  a: Station,
  b: Station,
  x: number,
  z: number,
): Hit | undefined {
  if (
    Math.abs(a.x - x) > projectionReach ||
    Math.abs(a.z - z) > projectionReach
  )
    return;
  const u = x - a.x,
    v = z - a.z,
    dx = b.x - a.x,
    dz = b.z - a.z;
  const f = Math.max(
    0,
    Math.min(1, (u * dx + v * dz) / (dx * dx + dz * dz || 1)),
  );
  const d2 = ((u - dx * f) ** 2 + (v - dz * f) ** 2) * 69 ** 2;
  if (d2 > 1.45 ** 2) return;
  return { index: f < 0.5 ? a.index : b.index, m: a.m + (b.m - a.m) * f, d2 };
}

function bestArm(p: Node, q: Point) {
  const x = q.x - p.x,
    z = q.z - p.z;
  let score = 0.55 * Math.hypot(x, z),
    best: Link | undefined;
  for (const e of p.links) {
    const dot = (x * e.dx + z * e.dz) * (e.a === p ? 1 : -1);
    if (dot > score) {
      score = dot;
      best = e;
    }
  }
  return best;
}

// Traverse short fragments of a single arm only until the next real
// junction. Never follow a crossing centreline that merely passes nearby.
function cutArm(
  samples: Station[],
  node: Node,
  first: Link,
  hit: Hit,
  side: number,
  step: number,
) {
  let a = node,
    e = first,
    travelled = 0;
  const from = Math.max(0, hit.index - Math.ceil(48 / step));
  const to = Math.min(samples.length - 1, hit.index + Math.ceil(48 / step));
  while (travelled < 48) {
    const b = otherEnd(e, a),
      dx = e.dx * (e.a === a ? 1 : -1),
      dz = e.dz * (e.a === a ? 1 : -1);
    const reach = e.width * 0.5 + 0.38;
    const lo = Math.max(
      from,
      hit.index - Math.ceil((travelled + e.metres + reach + 4) / step),
    );
    const hi = Math.min(
      to,
      hit.index + Math.ceil((travelled + e.metres + reach + 4) / step),
    );
    for (let i = lo; i <= hi; i++) {
      const s = samples[i];
      // Intersect the *drawn* kerb, including at an oblique fork.
      const edge = side * (s.width * 0.5 + 0.2);
      const x = (s.x - a.x) * 69 + s.nx * edge,
        z = (s.z - a.z) * 69 + s.nz * edge;
      const along = dx * x + dz * z;
      if (along < -0.75 || along > e.metres + 0.75) continue;
      const across = Math.abs(dx * z - dz * x);
      const weight = Math.max(0, Math.min(1, (reach + 1.15 - across) / 1.15));
      if (side > 0) s.left = Math.max(s.left, weight);
      else s.right = Math.max(s.right, weight);
    }
    travelled += e.metres;
    if (b.links.length !== 2 || b === node) break;
    const next = b.links[0] === e ? b.links[1] : b.links[0];
    if (next.kind > 10 || (next.bits & BRIDGE) !== (e.bits & BRIDGE)) break;
    if ((dx * next.dx + dz * next.dz) * (next.a === b ? 1 : -1) < 0.35) break;
    a = b;
    e = next;
  }
}

export function openings(
  graph: Graph,
  samples: Station[],
  at: (t: number) => Vector3,
  length: number,
  step: number,
  mouths: Set<number>,
  controls: Map<number, number>,
) {
  const candidates = new Map<Node, Hit>();
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i],
      b = samples[i + 1];
    for (const e of [a.link, b.link]) {
      if (!e) continue;
      for (const p of [e.a, e.b]) {
        if (p.links.length < 3) continue;
        const hit = project(a, b, p.x, p.z);
        if (!hit || hit.d2 > 0.96 ** 2) continue;
        hit.index -= samples[0].index;
        if (hit.d2 < (candidates.get(p)?.d2 ?? Infinity))
          candidates.set(p, hit);
      }
    }
  }
  for (const [p, hit] of candidates) {
    const prev = at(Math.max(0, hit.m - 2.4) / length),
      next = at(Math.min(length, hit.m + 2.4) / length);
    const enter = hit.m > 0.8 ? bestArm(p, prev) : undefined;
    const leave = length - hit.m > 0.8 ? bestArm(p, next) : undefined;
    if (
      (!enter && hit.m > 0.8) ||
      (!leave && length - hit.m > 0.8) ||
      enter === leave
    )
      continue;
    if ((enter?.kind ?? 0) > 10 && (leave?.kind ?? 0) > 10) continue;
    if (enter && leave && enter.bits & leave.bits & BRIDGE) continue;
    const dx = next.x - prev.x,
      dz = next.z - prev.z;
    for (const e of p.links) {
      if (e === enter || e === leave || e.kind > 10) continue;
      // A shared rounded XY pair is insufficient across layer changes.
      const level = e.detail?.layer ?? 0;
      if (
        enter &&
        leave &&
        ((level !== (enter.detail?.layer ?? 0) &&
          level !== (leave.detail?.layer ?? 0)) ||
          (e.bits ^ enter.bits) & (e.bits ^ leave.bits) & BRIDGE)
      )
        continue;
      const cross = (e.dx * dz - e.dz * dx) * (p === e.a ? 1 : -1);
      if (Math.abs(cross) < 0.025 * Math.hypot(dx, dz)) continue;
      cutArm(samples, p, e, hit, Math.sign(cross), step);
    }
  }
  // "mouths" is also the scenery exclusion set. A lamp positioned
  // normal to the exit of a sharp bend may land in the approach lane,
  // even with no side road on the inside. Reserve the swept corner for
  // furniture only. Never widen the gap painted into the road.
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const reach = Math.ceil((s.width * 0.5 + 2.65) / step);
    const a = samples[Math.max(0, i - reach)],
      b = samples[Math.min(samples.length - 1, i + reach)];
    if (a.dx * b.dx + a.dz * b.dz < 0.9) {
      const side = Math.sign(a.dz * b.dx - a.dx * b.dz);
      if (side)
        for (let h = -1; h <= 1; h++)
          mouths.add((Math.round(s.m / 2) + h) * 3 + side);
    }
    for (const sign of [-1, 1]) {
      if ((sign > 0 ? s.left : s.right) < 0.12) continue;
      for (let h = -1; h <= 1; h++)
        mouths.add((Math.round(s.m / 2) + h) * 3 + sign);
    }
  }

  const points: { m: number; kind: number }[] = [];
  const crossings: Crossing[] = [];
  const runs = graph.controls.length >= 16 ? controlBounds(samples) : undefined;
  for (const control of graph.controls) {
    const [kind, x, z, , , , detail] = control;
    if (kind === -2 && detail?.marking === 1) continue;
    let best: Hit | undefined;
    for (let i = 0; i < samples.length - 1; i++) {
      if (runs && i % runSize === 0) {
        const r = runs[i / runSize];
        if (
          r.x - x > projectionReach ||
          x - r.X > projectionReach ||
          r.z - z > projectionReach ||
          z - r.Z > projectionReach
        ) {
          i += runSize - 1;
          continue;
        }
      }
      const q = project(samples[i], samples[i + 1], x, z);
      if (q && q.d2 < (best?.d2 ?? Infinity)) best = q;
    }
    if (!best) continue;
    const s = samples[best.index - samples[0].index];
    if (!s.link || s.bits & BRIDGE || s.link.kind > 10) continue;
    // A mapped control on a side street may be close to the centreline
    // without belonging to the road we are following.
    if (
      s.link &&
      dist(s.link.a, { x, z }) > 0.01 &&
      dist(s.link.b, { x, z }) > 0.01 &&
      best.d2 > 0.5 ** 2
    )
      continue;
    // Keep painted crossings independent of the coarser signal/prop slots.
    const paint = graph.paint.byPoint.get(control);
    if (paint && !s.link.detail?.layer) crossings.push({ m: best.m, paint });
    if (kind === -1 || detail?.marking === 2) points.push({ m: best.m, kind });
  }
  const last = [-Infinity, -Infinity, -Infinity];
  for (const { m, kind } of points.sort((a, b) => a.m - b.m)) {
    if (m - last[-kind] < (kind === -1 ? 24 : 9)) continue;
    const slot = Math.round(m / 2);
    if (!controls.has(slot) || kind === -1) controls.set(slot, kind);
    last[-kind] = m;
  }
  const stops: { m: number; side: number }[] = [];
  const seen = new Set<Link>();
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i],
      e = s.link,
      stop = e?.detail?.stop;
    if (!e || !stop || seen.has(e)) continue;
    seen.add(e);
    for (const bit of [1, 2]) {
      if (!(stop & bit)) continue;
      const p = bit === 1 ? e.a : e.b;
      let best: Hit | undefined;
      for (let k = Math.max(0, i - 2); k + 1 < samples.length; k++) {
        if (k > i + 2 && samples[k - 2].link !== e) break;
        const hit = project(samples[k], samples[k + 1], p.x, p.z);
        if (hit && hit.d2 < (best?.d2 ?? Infinity)) best = hit;
      }
      if (best)
        stops.push({ m: best.m, side: (bit === 2) === s.forward ? 1 : -1 });
    }
  }
  approaches(crossings, samples, step);
  return { crossings, stops };
}
