import { tilePhase } from "./paint-phase.ts";
import { crossPaint } from "./cross-paint.ts";
import type { FormationEdge } from "./formations.ts";
import type { SpanEdge } from "./spans.ts";
import type { Detail } from "./supplement.ts";
import { carriageway } from "./width.ts";

// Tile-local coordinates have been converted to scene units. Never snap
// two nearby endpoints together here. The source resolution is 1/128 unit.
export type Segment = [
  number,
  number,
  number,
  number,
  number,
  number,
  Detail?,
  SpanEdge?,
  FormationEdge?,
];
export type Point = { x: number; z: number };
export type Node = Point & { links: Link[] };
export type Link = {
  a: Node;
  b: Node;
  dx: number;
  dz: number;
  metres: number;
  width: number;
  kind: number;
  bits: number;
  detail?: Detail;
  structure?: SpanEdge;
  fill?: FormationEdge;
  dash?: number;
};
const cell = (x: number, z: number) =>
  Math.floor(x * 4) * 65536 + Math.floor(z * 4);
const nodeKey = (x: number, z: number) =>
  Math.round(x * 128) * 2097152 + Math.round(z * 128);
export const otherEnd = (e: Link, p: Node) => (e.a === p ? e.b : e.a);

export function distanceSquared(x: number, z: number, e: Link) {
  const u = (x - e.a.x) * 69,
    v = (z - e.a.z) * 69;
  const t = Math.max(0, Math.min(e.metres, u * e.dx + v * e.dz));
  return (u - t * e.dx) ** 2 + (v - t * e.dz) ** 2;
}

// Build a small graph around the current route window, including incident
// segments from adjacent source tiles. Only endpoints are graph vertices.
export function network(rows: Iterable<Segment>) {
  const nodes = new Map<number, Node>();
  const cells = new Map<number, Link[]>();
  const links = new Map<Segment, Link>();
  const controls: Segment[] = [];
  let approaches = false;
  function endpoint(x: number, z: number, ref?: number) {
    // Quantized collisions have exact source node identities when available.
    const key = ref ? -1e14 - ref : nodeKey(x, z);
    let p = nodes.get(key);
    if (!p) {
      p = { x, z, links: [] };
      nodes.set(key, p);
    }
    return p;
  }
  for (const row of rows) {
    const [kind, x, z, X, Z, bits, detail, structure, fill] = row;
    if (kind < 0) {
      controls.push(row);
      continue;
    }
    const len = Math.hypot(X - x, Z - z);
    if (!len) continue;
    const a = endpoint(x, z, detail?.start),
      b = endpoint(X, Z, detail?.end);
    // Repeated exports of the same endpoint pair are not separate arms.
    if (
      a.links.some(
        (e) => otherEnd(e, a) === b && e.kind === kind && e.bits === bits,
      )
    )
      continue;
    const e = {
      a,
      b,
      dx: (X - x) / len,
      dz: (Z - z) / len,
      metres: len * 69,
      dash: tilePhase(row),
      width: structure?.span.section[0] ?? carriageway(kind % 10, bits, detail),
      structure,
      fill,
      detail,
      kind,
      bits,
    };
    a.links.push(e);
    b.links.push(e);
    links.set(row, e);
    if (structure?.span.bearings) approaches = true;
    const steps = Math.ceil(len * 8);
    let previous = NaN;
    for (let i = 0; i <= steps; i++) {
      const key = cell(x + ((X - x) * i) / steps, z + ((Z - z) * i) / steps);
      if (key === previous) continue;
      previous = key;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key)!.push(e);
    }
  }
  // Spatial lookup is for matching positions, never for deciding topology.
  function match(p: Point, dx: number, dz: number) {
    let best: Link | undefined,
      score = 1.15 ** 2;
    const id = cell(p.x, p.z);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const group = cells.get(id + i * 65536 + j);
        if (!group) continue;
        for (const e of group) {
          const cross = dx * e.dz - dz * e.dx;
          if (Math.abs(cross) > 0.88) continue;
          const error = distanceSquared(p.x, p.z, e) + cross * cross * 0.8;
          if (error < score) {
            best = e;
            score = error;
          }
        }
      }
    return best;
  }
  // Intersect a transverse section with parallel mapped centre lines.
  // Positive offset is to the left of travel. A hit is geometry only,
  // never a connection or a claim that either road is accessible.
  function parallels(p: Point, nx: number, nz: number, range: number) {
    const id = cell(p.x, p.z),
      span = Math.ceil((range + 4.32) / 17.25);
    const all = new Map<Link, number>();
    for (let i = -span; i <= span; i++)
      for (let j = -span; j <= span; j++) {
        const group = cells.get(id + i * 65536 + j);
        if (!group) continue;
        for (const e of group) {
          if (all.has(e)) continue;
          const tangent = e.dz * nx - e.dx * nz;
          if (Math.abs(tangent) < 0.84) continue;
          const u = (e.a.x - p.x) * 69,
            v = (e.a.z - p.z) * 69;
          const t = (u * nz - v * nx) / tangent;
          if (t < 0 || t > e.metres) continue;
          const d = (u + t * e.dx) * nx + (v + t * e.dz) * nz;
          if (Math.abs(d) <= range) all.set(e, d);
        }
      }
    return all;
  }
  // Source lines are indexed at most 8.625 m apart. Adjacent grid cells
  // include a line crossing within 3.45 m of a route sample, even if its
  // vertices are far outside the immediate neighbourhood.
  function nearby(p: Point, into: Set<Link>) {
    const id = cell(p.x, p.z);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const group = cells.get(id + i * 65536 + j);
        if (group) for (const e of group) into.add(e);
      }
  }
  function nearLane(
    x: number,
    z: number,
    radius: number,
    accept?: (e: Link) => boolean,
  ) {
    const id = cell(x, z);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const group = cells.get(id + i * 65536 + j);
        if (!group) continue;
        for (const e of group)
          if (
            e.kind < 10 &&
            distanceSquared(x, z, e) < (e.width / 2 + radius) ** 2 &&
            (!accept || accept(e))
          )
            return true;
      }
    return false;
  }
  return {
    nodes,
    links,
    approaches,
    controls,
    match,
    nearLane,
    nearby,
    parallels,
    paint: crossPaint(nodes.values(), controls),
  };
}
export type Graph = ReturnType<typeof network>;
