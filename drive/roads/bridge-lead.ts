import type { BufferGeometry } from "three";
import type { Details } from "./details.ts";
import { distanceSquared, type Graph, type Link } from "./network.ts";
import type { Station } from "./openings.ts";
import { BRIDGE, UNPAVED, SIDEWALK } from "../street-profile.ts";

type Height = (x: number, z: number) => number;
type Lead = {
  s: Station;
  sign: number;
  first?: number;
  last?: number;
};
type Row = {
  x: number;
  z: number;
  y: number;
  dx: number;
  dz: number;
  toe: number;
  m: number;
};
type Run = Row[];

// A route can stop at the first node of a short straight landing.
// Narrow a hard shoulder on the dry side without moving the road,
// adding a sidewalk to the map or lengthening the bridge span.
export function leadEdges(samples: Station[], geo: BufferGeometry) {
  const last = geo.attributes.position.count / 2 - 1;
  let result: Map<Link, Lead> | undefined;
  for (const s of [samples[0], samples.at(-1)]) {
    if (
      !s ||
      !(s.bits & BRIDGE) ||
      (s.index !== 0 && s.index !== last) ||
      s.span ||
      s.bankPath ||
      s.opposite ||
      s.median ||
      geo.userData.under?.[s.index]
    )
      continue;
    const e = s.link;
    if (
      !e ||
      !(e.bits & BRIDGE) ||
      e.bits & (UNPAVED | SIDEWALK) ||
      e.detail?.layer !== 1 ||
      e.fill ||
      e.structure ||
      e.kind < 5 ||
      e.kind > 9 ||
      e.width < 4 ||
      e.width > 9 ||
      e.metres < 35 ||
      Math.abs(s.width - e.width) > 0.1
    )
      continue;
    const sign = s.index === 0 ? -1 : 1;
    const joint = s.forward === (sign === 1) ? e.b : e.a;
    if (
      joint.links.length !== 2 ||
      Math.hypot(s.x - joint.x, s.z - joint.z) * 69 > 0.52
    )
      continue;
    const r = joint.links.find((q) => q !== e);
    if (
      !r ||
      r.fill ||
      r.structure ||
      r.detail?.layer ||
      r.detail?.foot ||
      r.bits & (BRIDGE | UNPAVED | SIDEWALK) ||
      r.width !== e.width ||
      r.kind !== e.kind ||
      r.metres < 22
    )
      continue;
    const forward = r.a === joint ? 1 : -1;
    if ((s.dx * r.dx + s.dz * r.dz) * sign * forward < 0.996) continue;
    (result ??= new Map()).set(r, { s, sign });
  }
  return result;
}

// On a shallow cut the raw terrain can be higher than the finished
// surface. Accept only a point over the same surveyed continuation,
// within the flat part of the cut and near its actual deck height.
// Keep 1 m of the 3.28 m cut margin for tessellation and crossfall.
function cutAt(
  line: number[] | undefined,
  e: Link,
  x: number,
  z: number,
  y: number,
) {
  if (!line) return false;
  for (let j = 4; j < line.length; j += 4) {
    if (line[j + 3] !== e.width) continue;
    const u = (line[j] - line[j - 4]) * 69,
      v = (line[j + 1] - line[j - 3]) * 69;
    const l = Math.hypot(u, v);
    if (!(l > 0.1) || Math.abs(e.dx * v - e.dz * u) > 0.01 * l) continue;
    const a = (x - line[j - 4]) * 69,
      b = (z - line[j - 3]) * 69;
    const t = Math.max(0, Math.min(1, (a * u + b * v) / (l * l)));
    if (Math.hypot(a - t * u, b - t * v) > e.width / 2 + 2.28) continue;
    const near = (line[j - 2] + (line[j + 2] - line[j - 2]) * t) * 69;
    if (Math.abs(y - near) < 0.095) return true;
  }
  return false;
}

// Read both rims after their true height constraints and any adaptive
// subdivision. A rejected side must not affect the opposite side.
export function fitLeads(
  mesh: BufferGeometry,
  leads: Map<Link, Lead>,
  graph: Graph,
  paths: Graph | undefined,
  walls: number[][],
  height: Height,
  terrain: number[][],
  sea?: Height,
) {
  const { position: p, carriage: c } = mesh.attributes;
  const runs: Run[] = [];
  function side(arm: Link, lead: Lead, sign: number) {
    const { s, first, last } = lead;
    const edge = sign > 0 ? s.vergeL : s.vergeR;
    if (
      first == null ||
      last == null ||
      (sign > 0 ? s.sideL : s.sideR) ||
      edge < 0.7 ||
      edge > 2.2
    )
      return;
    const nx = s.nx * sign,
      nz = s.nz * sign;
    const dx = s.dx * lead.sign,
      dz = s.dz * lead.sign;
    const run: Run = [];
    const aim = s.width / 2 + edge;
    // The ordinary approach should be free of intersecting features.
    // Use complete local graphs here, including long crossing segments.
    function available(x: number, z: number, r: number) {
      if ((sea?.(x, z) ?? -Infinity) > -r - 2) return false;
      for (const g of [graph, paths])
        if (g)
          for (const e of g.links.values())
            if (
              e !== arm &&
              e !== s.link &&
              distanceSquared(x, z, e) < (r + e.width / 2 + 1) ** 2
            )
              return false;
      for (const line of walls)
        for (let i = 0; i < line.length; i += 4) {
          if (
            Math.min(line[i], line[i + 2]) <= x + r / 69 &&
            Math.max(line[i], line[i + 2]) >= x - r / 69 &&
            Math.min(line[i + 1], line[i + 3]) <= z + r / 69 &&
            Math.max(line[i + 1], line[i + 3]) >= z - r / 69
          )
            return false;
        }
      return true;
    }
    const rim: { x: number; z: number; y: number; m: number; w: number }[] = [];
    for (let i = first; i < last; i++) {
      if (Math.abs(c.getX(i)) !== c.getZ(i)) continue;
      const x = (p.getX(i) - s.x) * 69,
        z = (p.getZ(i) - s.z) * 69;
      const w = x * nx + z * nz;
      if (w <= 0) continue;
      const m = x * dx + z * dz;
      if (m > 23) continue;
      rim.push({ x, z, y: p.getY(i) * 69, m, w });
    }
    rim.sort((a, b) => a.m - b.m);
    if (!rim.length || Math.abs(rim[0].m) > 0.46 || rim.at(-1)!.m < 16) return;
    const shoulder = aim - rim[0].w;
    if (shoulder < 0.52 || shoulder > 2.35) return;
    // Retain the full edge for roughly a carriageway width, then
    // return to the normal section over at least four times its run.
    const keep = Math.max(4.5, s.width);
    const end = keep + Math.max(8, shoulder * 4);
    if (rim.at(-1)!.m < end) return;
    for (let i = 0; i < rim.length - 1; i++) {
      const a = rim[i],
        b = rim[i + 1];
      if (a.m >= end) break;
      const l = b.m - a.m;
      if (
        !(
          l > 0.03 &&
          l < 7.8 &&
          Math.abs(b.y - a.y) < 0.15 * l + 0.02 &&
          Math.abs(b.w - a.w) < 0.12 * l + 0.05
        )
      )
        return;
      const reach = Math.min(l, end - a.m);
      const n = Math.ceil(reach / 1.6);
      for (let k = i ? 1 : 0; k <= n; k++) {
        const t = (reach * k) / (n * l);
        const m = a.m + t * l;
        const blend = Math.max(0, Math.min(1, (m - keep) / (end - keep)));
        const w =
          (aim - (a.w + (b.w - a.w) * t)) *
          (1 - blend * blend * (3 - 2 * blend));
        if (!(w >= 0 && w <= 2.35)) return;
        const x = s.x + (a.x + (b.x - a.x) * t) / 69,
          z = s.z + (a.z + (b.z - a.z) * t) / 69;
        const y = a.y + (b.y - a.y) * t;
        const soil = height(x + (w * nx) / 69, z + (w * nz) / 69) * 69;
        if (
          soil < 8 ||
          soil - y > 0.24 ||
          (soil > y - 0.065 &&
            !cutAt(
              terrain[lead.sign < 0 ? 0 : 1],
              arm,
              x + (w * nx) / 69,
              z + (w * nz) / 69,
              y,
            )) ||
          y - soil > 16 ||
          !available(
            x + (0.5 * w * nx) / 69,
            z + (0.5 * w * nz) / 69,
            1.8 + 0.5 * w,
          )
        )
          return;
        run.push({
          x,
          z,
          y,
          dx: nx * w,
          dz: nz * w,
          toe: Math.min(y - 0.48, soil - 0.48),
          m,
        });
      }
    }
    const head = run[0];
    if (!head || run.length < 7) return;
    const margin = 0.13 + Math.abs(head.m);
    run.unshift({
      ...head,
      x: head.x - (dx * margin) / 69,
      z: head.z - (dz * margin) / 69,
      m: head.m - margin,
    });
    runs.push(run);
  }
  for (const [link, lead] of leads) {
    side(link, lead, 1);
    side(link, lead, -1);
  }
  if (runs.length) mesh.userData.leads = runs;
}

// Chamfer the end of the concrete upstand. Keep it outside the
// walking line, low over the taper and separate from any steel rails.
function wing(b: Details, run: Run) {
  let last = -1;
  for (let i = 1; i < run.length - 1; i++) {
    const q = run[i];
    const width = Math.hypot(q.dx, q.dz);
    if (width < 0.4) break;
    const nx = q.dx / width,
      nz = q.dz / width;
    const dx = (run[i + 1].x - q.x) * 69,
      dz = (run[i + 1].z - q.z) * 69;
    const l = Math.hypot(dx, dz);
    const shift = i === 1 ? -q.m + 0.025 : 0;
    const x = q.x + (q.dx + (shift * dx) / l) / 69,
      z = q.z + (q.dz + (shift * dz) / l) / 69;
    const h = Math.max(0.06, 0.25 - 0.027 * Math.max(0, q.m - 3));
    const row = b.row({ x, z, nx, nz }, q.y - 0.018 * width, [
      [-0.065, -0.15, 0x63605c],
      [-0.065, h - 0.025, 0x969382],
      [-0.033, h, 0xd4d1bc],
      [0.109, h, 0xcac9b7],
      [0.139, h - 0.025, 0xaea997],
      [0.139, -0.15, 0x726f65],
    ]);
    if (last < 0) b.cap(row, 6);
    else b.strip(last, row, 6);
    last = row;
  }
  if (last >= 0) b.cap(last, 6);
}

export function drawLeads(b: Details, runs: Run[]) {
  for (const run of runs) {
    wing(b, run);
    let prior = -1;
    for (const q of run) {
      const x = 69 * (q.x - b.ox),
        z = 69 * (q.z - b.oz);
      const dist = Math.hypot(q.dx, q.dz);
      const k = b.position.length / 3;
      b.vertex(x, q.y, z, 0x716e67);
      b.vertex(x + q.dx, q.y - 0.018 * dist, z + q.dz, 0x918c80);
      b.walkEnds.push(k, q.m, 0, k + 1, q.m, dist);
      if (prior >= 0) {
        b.faces.push(prior, k, prior + 1);
        if (dist > 1e-5) b.faces.push(prior + 1, k, k + 1);
      }
      prior = k;
    }
    function wall(q: Row, outer: boolean) {
      const x = 69 * (q.x - b.ox) + (outer ? q.dx : 0),
        z = 69 * (q.z - b.oz) + (outer ? q.dz : 0);
      const h = q.y - (outer ? 0.018 * Math.hypot(q.dx, q.dz) : 0);
      const k = b.position.length / 3;
      b.vertex(x, h, z, 0x857f72);
      b.vertex(x, h - 0.17, z, 0xa09b8d);
      b.vertex(x, q.toe, z, 0x686352);
      return k;
    }
    for (let i = 0; i < run.length; i++) {
      const a = run[i ? i - 1 : 0],
        c = run[i];
      const first = wall(a, i > 0);
      b.strip(first, wall(c, true), 3);
      b.fillWalls.push(first);
    }
  }
}
