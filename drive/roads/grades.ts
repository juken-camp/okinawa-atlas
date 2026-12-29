import * as T from "three";
import { boreGrades } from "./bore-grades.ts";
import type { Bore } from "./bores.ts";
import type { Station } from "./openings.ts";
import { locate, levelAt, type Located, type Span } from "./spans.ts";
import { recut } from "../verge.ts";
import { BRIDGE } from "../street-profile.ts";
import type { Graph } from "./network.ts";
import { landingAt, landingGrade } from "./landings.ts";

type Field = {
  seen: Set<number>;
  stations: Map<number, Located>;
  ends: Map<number, Located>;
};
const fields = new WeakMap<T.BufferGeometry, Field>();

// Work once on the whole overlap, not the moving draw window. In particular
// a 1.7 km edge with just two OSM nodes can carry a crest, a sag and a ramp.
// Match only continuous, nearly coincident runs on the route. Reject an
// isolated encounter (for example at the water's edge).
function project(
  g: T.BufferGeometry,
  span: Span,
  field: Field,
  count: number,
  step: number,
) {
  const p = g.attributes.position;
  let x0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    z1 = -Infinity;
  for (const [u, v] of span.line) {
    x0 = Math.min(x0, u / 128);
    z0 = Math.min(z0, v / 128);
    x1 = Math.max(x1, u / 128);
    z1 = Math.max(z1, v / 128);
  }
  const x = (i: number) => (p.getX(2 * i) + p.getX(2 * i + 1)) * 0.5;
  const z = (i: number) => (p.getZ(2 * i) + p.getZ(2 * i + 1)) * 0.5;
  let a = count,
    b = 0,
    last: Located | undefined;
  for (let i = 0; i <= count; i++) {
    const u = x(i),
      v = z(i);
    if (u < x0 - 0.02 || u > x1 + 0.02 || v < z0 - 0.02 || v > z1 + 0.02) {
      last = undefined;
      continue;
    }
    const h = Math.max(0, i - 1),
      j = Math.min(count, i + 1);
    const s = locate(span, u, v, x(j) - x(h), z(j) - z(h));
    if (s && last && Math.abs(s.m - last.m) <= step * 1.25 + 0.05) {
      a = Math.min(a, i - 1);
      b = i;
      field.stations.set(i - 1, last);
      field.stations.set(i, s);
    }
    last = s;
  }
  return [a, b];
}

function normalAt(
  position: T.BufferAttribute,
  normal: T.BufferAttribute,
  i: number,
  n: number,
) {
  const a = 2 * Math.max(0, i - 1),
    b = 2 * Math.min(n, i + 1);
  const dx =
    (position.getX(b) +
      position.getX(b + 1) -
      position.getX(a) -
      position.getX(a + 1)) *
    0.5;
  const dz =
    (position.getZ(b) +
      position.getZ(b + 1) -
      position.getZ(a) -
      position.getZ(a + 1)) *
    0.5;
  const dy = position.getY(b) - position.getY(a);
  const u = position.getX(2 * i + 1) - position.getX(2 * i),
    v = position.getZ(2 * i + 1) - position.getZ(2 * i);
  const y = v * dx - u * dz;
  if (y <= 0) return;
  const scale = 1 / Math.hypot(dy * v, y, u * dy);
  for (const k of [2 * i, 2 * i + 1])
    normal.setXYZ(k, -v * dy * scale, y * scale, u * dy * scale);
}

export function fitGrades(
  g: T.BufferGeometry,
  length: number,
  spans: Span[],
  bores: Bore[] = [],
  height?: (x: number, z: number) => number,
  graph?: Graph,
) {
  const refit = height && boreGrades(g, length, bores, height);
  if (!spans.length && !refit) return;
  let field = fields.get(g);
  if (!field) {
    field = { seen: new Set(), stations: new Map(), ends: new Map() };
    fields.set(g, field);
  }
  const p = g.attributes.position as T.BufferAttribute;
  const n = p.count / 2 - 1,
    step = length / n;
  let first = refit ? 0 : n,
    last = refit ? n : 0;
  const marks = field.stations;
  for (const s of spans) {
    if (!field.seen.has(s.way)) {
      field.seen.add(s.way);
      const [a, b] = project(g, s, field, n, step);
      if (a < b) {
        first = Math.min(first, a);
        last = Math.max(last, b);
      }
    }
    // The profile packet can arrive before the incident street. Retry
    // the endpoint check on graph changes without rescanning the route.
    if (graph)
      for (const i of [0, n]) {
        if (marks.has(i)) continue;
        const anchor = landingAt(g, s, graph, i, step);
        if (!anchor) continue;
        field.ends.set(i, anchor);
        marks.set(i, anchor);
        first = Math.min(first, i);
        last = Math.max(last, i);
      }
  }
  if (first > last || (!marks.size && !refit)) return;
  const initial = (i: number) =>
    g.userData.boreBase?.[Math.max(0, Math.min(n, i))] ??
    g.userData.initialDeck(Math.max(0, Math.min(1, i / n))) * 69;
  const write = (i: number, y: number) => {
    p.setY(2 * i, y / 69);
    p.setY(2 * i + 1, y / 69);
    first = Math.min(first, i);
    last = Math.max(last, i);
  };
  const active: number[] = [];
  for (let i = first; i <= last; i++) {
    const s = marks.get(i);
    if (!s) continue;
    write(i, levelAt(s.span, s.m));
    if (!marks.has(i - 1) || !marks.has(i + 1)) active.push(i);
  }
  for (const end of active)
    for (const sign of [1, -1]) {
      if (marks.has(end + sign)) continue;
      // Blend to the unmodified island DEM with the measured tangent at
      // the abutment and the terrain tangent at the far end. Short trips
      // truncate this curve rather than forcing an early drop to sea level.
      let y = p.getY(2 * end) * 69;
      const startY = y;
      const joint = field.ends.get(end);
      const rise = joint
        ? ((y - levelAt(joint.span, joint.m + (joint.m === 0 ? 3 : -3))) *
            step) /
          3
        : y - p.getY(2 * (end - sign)) * 69;
      if (joint) {
        if (sign !== (end ? -1 : 1)) continue;
        if (landingGrade(g, end, step, y, rise, initial, marks, write))
          continue;
      }
      const count = Math.ceil(
        T.MathUtils.clamp(15 * Math.abs(y - initial(end)), 78, 435) / step,
      );
      const target = end + sign * count;
      const targetY = initial(target);
      const slope = (initial(target + sign) - initial(target - sign)) * 0.5;
      for (let k = 1; ; k++) {
        const i = end + sign * k;
        if (i < 0 || i > n || marks.has(i)) break;
        const t = Math.min(k / count, 1),
          u = 1 - t;
        const base = initial(i);
        const estimate =
          t === 1
            ? base
            : startY +
              (targetY - startY) * t * t * (3 - 2 * t) +
              count * t * u * (rise * u - slope * t);
        // Do not cut a new trench in the hill on the landward side.
        const goal =
          startY >= initial(end) ? Math.max(base, estimate) : estimate;
        y = T.MathUtils.clamp(goal, y - 0.145 * step, y + 0.145 * step);
        write(i, y);
        if (t === 1 && y === base) break;
      }
    }
  g.userData.landings = field.ends.size;
  g.userData.bridgeCount = marks.size - field.ends.size;
  g.userData.gradeRevision = (g.userData.gradeRevision ?? 0) + 1;
  changedDeck(g, first, last);
}

export function changedDeck(g: T.BufferGeometry, first: number, last: number) {
  const p = g.attributes.position as T.BufferAttribute,
    normal = g.attributes.normal as T.BufferAttribute;
  const n = p.count / 2 - 1;
  g.userData.graded = true;
  const lo = Math.max(0, first - 1),
    hi = Math.min(n, last + 1);
  for (let i = lo; i <= hi; i++) normalAt(p, normal, i, n);
  for (const attr of [p, normal]) {
    attr.addUpdateRange(6 * lo, 6 * (hi - lo + 1));
    attr.needsUpdate = true;
  }
  g.boundingSphere = null;
  g.boundingBox = null;
  recut(g.userData.deck);
}

export function bearing(g: T.BufferGeometry, index: number) {
  return fields.get(g)?.ends.get(index);
}

// Elsewhere a side street is recessed beneath the active road to avoid
// two coincident markings. There is no active ribbon beyond a bearing.
export function backgroundDeck(g: T.BufferGeometry, span: Span, m: number) {
  let recess = 0.105;
  const ends = fields.get(g)?.ends;
  if (ends)
    for (const tip of ends.values()) {
      if (span.way !== tip.span.way) continue;
      const t = T.MathUtils.smoothstep(Math.abs(tip.m - m), 0, 11);
      recess = Math.min(recess, T.MathUtils.lerp(0.012, 0.105, t));
    }
  return (levelAt(span, m) - recess) / 69;
}

// Keep physical side widths in the direction of travel. Expansion
// joints, railings, and the walking offset all share this section.
export function spanSection(g: T.BufferGeometry, s: Station) {
  const field = fields.get(g);
  if (field?.ends.has(s.index)) return;
  const p = field?.stations.get(s.index);
  if (!p || !(s.bits & BRIDGE)) return;
  const [width, l, r, a, b] = p.span.section;
  s.span = p;
  s.width = width;
  s.shoulderL = p.along ? l : r;
  s.shoulderR = p.along ? r : l;
  const walkL = p.along ? a : b,
    walkR = p.along ? b : a;
  s.vergeL = s.shoulderL + walkL;
  s.vergeR = s.shoulderR + walkR;
  s.sideL = walkL ? 2 : 1;
  s.sideR = walkR ? 2 : 1;
  s.paveL = walkL ? 3 : 0;
  s.paveR = walkR ? 3 : 0;
  // Without a dedicated path, leave room for the walking envelope
  // between the white edge stripe and the barrier, on either shoulder.
  s.walkL = width / 2 + (walkL ? s.shoulderL + walkL * 0.5 : s.shoulderL * 0.5);
  s.walkR = width / 2 + (walkR ? s.shoulderR + walkR * 0.5 : s.shoulderR * 0.5);
}
