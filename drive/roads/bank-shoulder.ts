import { MathUtils, type BufferGeometry } from "three";
import type { Details } from "./details.ts";
import type { Station } from "./openings.ts";
import { bearing } from "./grades.ts";
import type { Graph, Link } from "./network.ts";
import type { Landing } from "./landings.ts";

type Height = (x: number, z: number) => number;
// Only carry the linear reference and the completed edge vertex range.
// Retaining a Link would keep the rest of an old street graph alive.
export type BankArm = {
  index: number;
  seat: number;
  x: number;
  z: number;
  dx: number;
  dz: number;
  metres: number;
  phase: number;
  first: number;
  last: number;
  head: boolean;
  tail: boolean;
};
type Row = {
  d: number;
  x: number;
  z: number;
  nx: number;
  nz: number;
  w: number;
  y: number;
  mouth: number;
};
const { lerp, smoothstep } = MathUtils;
function between(a: Row, b: Row, t: number) {
  const p = { ...a };
  for (const k of ["x", "z", "nx", "nz", "w", "y", "d", "mouth"] as const)
    p[k] = lerp(a[k], b[k], t);
  return p;
}
function edge(
  g: BufferGeometry,
  arms: BankArm[],
  index: number,
  side: number,
  joint: Landing,
) {
  const a = g.attributes.carriage,
    p = g.attributes.position;
  const dir = joint.m ? 1 : -1,
    run = joint.setback!;
  const rows: Row[] = [];
  for (const arm of arms) {
    if (arm.index !== index) continue;
    const { x, z, dx, dz, metres, seat, phase } = arm;
    const sign = seat > 0 ? 1 : -1;
    for (let i = arm.first; i < arm.last; i++) {
      const w = a.getZ(i);
      if (w < 1 || Math.abs(a.getX(i) * side * sign * dir - w) > 0.001)
        continue;
      const m = a.getY(i) - phase;
      const d = run - Math.abs(seat) + (sign > 0 ? m : metres - m);
      const u = x + (dx * m) / 69,
        v = z + (dz * m) / 69;
      const nx = ((p.getX(i) - u) * 69) / w,
        nz = ((p.getZ(i) - v) * 69) / w;
      if (Math.hypot(nx, nz) > 1.25) continue;
      const mouth = Math.min(arm.head ? m : 20, arm.tail ? metres - m : 20);
      rows.push({ d, x: u, z: v, nx, nz, w, y: p.getY(i) * 69, mouth });
    }
  }
  rows.sort((a, b) => a.d - b.d);
  const path: Row[] = [];
  const limit = run + 0.72;
  for (const b of rows) {
    const a = path.at(-1);
    if (b.d < -0.03) continue;
    if (a && b.d - a.d < 0.91 && a.mouth < 0 && b.mouth < 0) {
      for (const k of ["x", "z", "nx", "nz", "d", "w", "y"] as const)
        a[k] = (a[k] + b[k]) * 0.5;
      continue;
    }
    if (a && b.d - a.d < 0.12) continue;
    if (b.d > limit) {
      if (a && limit - a.d > 0.21) {
        path.push(between(a, b, (limit - a.d) / (b.d - a.d)));
      }
      break;
    }
    path.push(b);
  }
  return path;
}

type Margin = { index: number; side: number; rows: Row[] };

// Keep the two existing roads separate at a crossing. A connected T
// can share its pavement, but must not inherit a raised curb across it.
export function fitMargins(
  g: BufferGeometry,
  geo: BufferGeometry,
  graph: Graph,
  samples: Station[],
  arms: BankArm[],
  seats: Map<Link, unknown>,
) {
  const rows: Margin[] = [];
  if (!samples.length) return;
  const connected = new Set<Link>();
  for (const e of seats.keys()) {
    connected.add(e);
    for (const p of [e.a, e.b])
      for (const q of p.links)
        if (!q.detail?.layer && !q.structure && !q.fill) connected.add(q);
  }
  for (const s of [samples[0], samples[samples.length - 1]]) {
    const joint = bearing(geo, s.index);
    if (!joint?.setback || joint.path || joint.span.pair) continue;
    const { span, along } = joint;
    const [w, l, r, P, Q] = span.section;
    const other = (q: Link) =>
      !connected.has(q) && q.structure?.span.way !== span.way;
    for (const side of [-1, 1]) {
      const path = edge(g, arms, s.index, side, joint);
      if (path.length < 2) continue;
      const left = side > 0 === along;
      const far = Math.max(
        w * 0.5 + (side > 0 ? l + P : r + Q),
        s.width * 0.5 + (left ? s.vergeL : s.vergeR),
      );
      function occupied({ x, z, nx, nz, w }: Row) {
        const r = w + (Math.max(w + 0.48, far) - w + 1.25) * 0.5;
        return graph.nearLane(
          x + (nx * r) / 69,
          z + (nz * r) / 69,
          r - w + 0.31,
          other,
        );
      }
      let piece: Row[] = [];
      function cut() {
        if (piece.length > 1) rows.push({ index: s.index, side, rows: piece });
        piece = [];
      }
      // Samples near a crossing can be many metres apart. Stop at
      // the last clear interpolation, keeping full-length rows elsewhere.
      let last: Row | undefined;
      function visit(b: Row, interior = false) {
        if (occupied(b)) {
          if (last && last !== piece.at(-1)) piece.push(last);
          cut();
          last = undefined;
          return;
        }
        if (!last || !interior) piece.push(b);
        last = b;
      }
      for (const [i, b] of path.entries()) {
        if (i > 0) {
          const a = path[i - 1],
            steps = Math.ceil((b.d - a.d) / 0.72);
          for (let j = 1; j < steps; j++) visit(between(a, b, j / steps), true);
        }
        visit(b);
      }
      cut();
    }
  }
  if (rows.length) g.userData.bankArms = rows;
}

export function bankShoulder(
  b: Details,
  g: BufferGeometry,
  branches: BufferGeometry,
  samples: Station[],
  height: Height,
) {
  const arms = branches.userData.bankArms as Margin[];
  if (!arms?.length || !samples.length) return;
  for (const s of [samples[0], samples[samples.length - 1]]) {
    const joint = bearing(g, s.index);
    if (!joint?.setback || joint.path || joint.span.pair) continue;
    const { span, setback: run, along } = joint;
    const [w, l, r, P, Q] = span.section;
    for (const { index, side, rows: path } of arms) {
      if (s.index !== index) continue;
      const left = side > 0 === along;
      const walk = side > 0 ? P : Q;
      const spanEdge = w * 0.5 + (side > 0 ? l : r) + walk;
      const roadEdge = s.width * 0.5 + (left ? s.vergeL : s.vergeR);
      // Use the shorter rail of each pair of consecutive sections.
      // The ground edge can drop abruptly under the live ribbon. Ease
      // toward it without ever lifting a section through the pavement.
      function outer(f: Row) {
        return Math.max(
          f.w + 0.48,
          lerp(spanEdge, roadEdge, smoothstep(f.d, 0, run)),
        );
      }
      const heights = path.map((f) => {
        const open = 1 - smoothstep(f.mouth, 2, 6);
        const bend = Math.abs(s.nx * f.nz - s.nz * f.nx);
        const t = smoothstep(f.d, Math.max(0, run - 2.9), run + 0.55);
        return f.y - 0.018 - 0.14 * open - (0.078 + 0.21 * bend) * t;
      });
      for (const dir of [1, -1]) {
        const n = path.length;
        for (let i = dir > 0 ? 1 : n - 2; i >= 0 && i < n; i += dir) {
          const j = i - dir,
            a = path[i],
            b = path[j];
          const dist = (h: number, k: number) =>
            Math.hypot(
              69 * (a.x - b.x) + a.nx * h - b.nx * k,
              69 * (a.z - b.z) + a.nz * h - b.nz * k,
            );
          const step = Math.min(dist(a.w, b.w), dist(outer(a), outer(b)));
          heights[i] = Math.min(heights[i], heights[j] + 0.123 * step);
        }
      }
      let prior: number | undefined;
      for (const [i, f] of path.entries()) {
        const t = smoothstep(f.d, 0, run);
        const edge = Math.max(f.w + 0.48, lerp(spanEdge, roadEdge, t));
        const pad = 0.55 + 0.25 * Math.max(0, 1 - smoothstep(f.d, 0, run));
        const rim = edge + pad;
        const { x, z, nx, nz, y } = f;
        const ground = height(x + (nx * edge) / 69, z + (nz * edge) / 69) * 69;
        const drop = y - heights[i];
        const out = -drop - 0.01 * (edge - f.w);
        const first = b.row(f, y, [
          [f.w - 0.17, -drop - 0.066, 0x515553],
          [f.w, -drop - 0.011, 0x64635c],
          [f.w + 0.17, -drop - 0.018, 0x848379],
          [f.w + 0.19, -drop - 0.006, 0x9c9c94],
          [f.w + 0.22, -drop + 0.006, 0xc4c4b8],
          [f.w + 0.31, -drop + 0.003, 0xb7b7ab],
          [edge - 0.035, out, walk ? 0xb7b1a6 : 0xa8a092],
          [edge, out - 0.017, 0x8d8f80],
          [edge + 0.02, out - 0.068, 0x8b877a],
          [rim, out - 0.108, 0x706f59],
          [rim + 0.43, Math.min(-0.85, ground - y - 0.54), 0x63614d],
        ]);
        const m = s.m + (s.index === 0 ? -1 : 1) * (run - f.d);
        const material = (left ? s.paveL : s.paveR) & 7;
        const band =
          material === 5 ? 48 : material === 4 ? 40 : material === 3 ? 32 : 24;
        b.walks.push(first + 3, m, edge - f.w - 0.22, band);
        b.aprons.push(first, m, first + 1, m, first + 2, m);
        b.soil.push(first + 8, first + 9);
        if (prior !== undefined) b.strip(prior, first, 11);
        else b.cap(first, 11);
        prior = first;
      }
      if (prior !== undefined) b.cap(prior, 11);
    }
  }
}
