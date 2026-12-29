import { ONE_WAY } from "../street-profile.ts";
import {
  distanceSquared,
  otherEnd,
  type Graph,
  type Link,
  type Node,
} from "./network.ts";
import { shoreAllowance } from "./foreshore.ts";
import type { Station } from "./openings.ts";

export type ChannelReach = { first: number; last: number; radius: number };
type Part = { e: Link; forward: boolean; reach: ChannelReach };
type Shore = (x: number, z: number) => number;

// Only a true node between matching bridge ways can replace an end cap.
// Ignore screen-space crossings and inconsistent one-way directions.
function continuation(a: Part, b: Part) {
  const e = a.e,
    q = b.e;
  return (
    e.kind === q.kind &&
    e.bits === q.bits &&
    e.width === q.width &&
    e.detail?.layer === q.detail?.layer &&
    (!(e.bits & ONE_WAY) ||
      (a.forward !== !!e.detail?.reverse) ===
        (b.forward !== !!q.detail?.reverse))
  );
}
function first(part: Part) {
  return part.forward ? part.e.a : part.e.b;
}
function last(part: Part) {
  return part.forward ? part.e.b : part.e.a;
}

// Reject nearby side roads and parallel strips that touch the proposed
// parapet, including a mapped pedestrian way below an ungraded crossing.
function isolated(graph: Graph, parts: Part[], p: number[]) {
  const start = first(parts[0]),
    end = last(parts[parts.length - 1]);
  const links = new Set(parts.map((p) => p.e));
  const outside = (q: Link) =>
    !links.has(q) &&
    q.a !== start &&
    q.b !== start &&
    q.a !== end &&
    q.b !== end;
  // Sample the actual parapet lines. A radius around an endpoint
  // would extend several metres into the next road on the same bank.
  for (const { reach } of parts) {
    for (let i = reach.first; i < reach.last; i += 2) {
      for (let j = 3 * i; j <= 3 * i + 3; j += 3) {
        const x = p[j],
          z = p[j + 2],
          u = p[j + 6] - x,
          v = p[j + 8] - z;
        const n = Math.max(1, Math.ceil((Math.hypot(u, v) * 69) / 1.2));
        for (let k = 0; k <= n; k++)
          if (graph.nearLane(x + (u * k) / n, z + (v * k) / n, 0.55, outside))
            return false;
      }
    }
  }
  return true;
}

// Signed row numbers preserve the source winding. At every join the
// final projected vertices must be identical at WebGL precision. Do
// not bridge even a small seam by stretching either road sideways.
function connected(p: number[], prior: number, current: number) {
  const a = prior < 0 ? ~prior : prior,
    b = current < 0 ? ~current : current;
  for (let side = 0; side < 2; side++) {
    const i = 3 * (a + (prior < 0 ? 1 - side : side));
    const j = 3 * (b + (current < 0 ? 1 - side : side));
    for (let k = 0; k < 3; k++)
      if (Math.fround(p[i + k]) !== Math.fround(p[j + k])) return false;
  }
  return true;
}

// A bend can already be just inland at the centre while its outer
// edge still overhangs water. Carry the same shore allowance as the
// terrain cut across a confirmed continuation on that bank.
function landing(
  d: number,
  node: Node,
  e: Link,
  available: Map<Link, ChannelReach>,
) {
  if (d > 0) return false;
  const q = node.links[0] === e ? node.links[1] : node.links[0];
  return d < -shoreAllowance || !available.has(q);
}

function chain(
  start: Node,
  firstLink: Link,
  available: Map<Link, ChannelReach>,
  shore: Shore,
) {
  const parts: Part[] = [];
  let node = start,
    e = firstLink;
  // A chain starts on land. Stop at the next confirmed bank, never at
  // a junction or a missing page inside the water.
  while (parts.length < available.size) {
    const reach = available.get(e);
    if (!reach) return;
    const part = { e, forward: e.a === node, reach };
    if (parts.length && !continuation(parts[parts.length - 1], part)) return;
    parts.push(part);
    node = otherEnd(e, node);
    const d = shore(node.x, node.z);
    if (!Number.isFinite(d)) return;
    if (landing(d, node, e, available)) {
      if (node === start) return;
      // Both banks can arrive first. Always traverse from the same
      // end after a seek, even if the source tile order has changed.
      if (
        parts.length > 1 &&
        (node.x < start.x || (node.x === start.x && node.z < start.z))
      ) {
        parts.reverse();
        for (const part of parts) part.forward = !part.forward;
      }
      return parts;
    }
    e = node.links[0] === e ? node.links[1] : node.links[0];
  }
}

function sectionRows(
  parts: Part[],
  samples: Station[],
  shore: Shore,
  vertices: number[],
) {
  const strip: number[] = [];
  let wet = false;
  for (const { e, reach, forward } of parts) {
    const { first, last, radius } = reach;
    // Walking lines may have independent graph nodes. Keep their
    // whole swept width clear, with a margin for the bevel.
    if (
      samples.some((s) => {
        const lip = Math.min(8.4, s.width * 0.5 + Math.max(s.vergeL, s.vergeR));
        return distanceSquared(s.x, s.z, e) < (radius + lip + 1) ** 2;
      })
    )
      return;
    for (let i = 1; i < last - first && !wet; i++) {
      const f = i / (last - first);
      wet =
        shore(e.a.x + f * (e.b.x - e.a.x), e.a.z + f * (e.b.z - e.a.z)) > 0.25;
    }
    for (let j = 0; j <= last - first; j += 2) {
      const k = forward ? first + j : last - j;
      const id = forward ? k : ~k;
      if (j === 0 && strip.length) {
        if (!connected(vertices, strip[strip.length - 1], id)) return;
      } else strip.push(id);
      // On the longer composite decks reserve room for the full
      // estimated ribs. No part of an approach is raised to fit them.
      if (
        parts.length > 1 &&
        Math.min(vertices[3 * k + 1], vertices[3 * k + 4]) * 69 < 1.35
      )
        return;
    }
  }

  if (wet) return strip;
}

export function channelRows(
  available: Map<Link, ChannelReach>,
  graph: Graph,
  samples: Station[],
  shore: Shore,
  vertices: number[],
) {
  const spans: number[][] = [];
  const joints: Node[] = [];
  const seen = new Set<Link>();
  for (const e of available.keys()) {
    if (seen.has(e)) continue;
    const a = shore(e.a.x, e.a.z),
      b = shore(e.b.x, e.b.z);
    if (!Number.isFinite(a) || !Number.isFinite(b) || (a > 0 && b > 0))
      continue;
    const start = landing(a, e.a, e, available)
      ? e.a
      : landing(b, e.b, e, available)
        ? e.b
        : undefined;
    if (!start) continue;
    const parts = chain(start, e, available, shore);
    if (!parts) continue;
    for (const { e } of parts) seen.add(e);
    if (parts.length > 1 && !isolated(graph, parts, vertices)) continue;
    const strip = sectionRows(parts, samples, shore, vertices);
    if (!strip) continue;
    spans.push(strip);
    for (let i = 1; i < parts.length; i++) joints.push(first(parts[i]));
  }
  return { spans, joints };
}
