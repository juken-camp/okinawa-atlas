import type { Details } from "./details.ts";
import { otherBank, type Formation } from "./formations.ts";
import { BRIDGE, UNPAVED } from "../street-profile.ts";
import type { Graph, Link, Node, Segment } from "./network.ts";
import { levelAt } from "./spans.ts";

type Point = { x: number; z: number; y: number };
function trace(bank: Formation, b: Pick<Details, "ox" | "oz">) {
  const line = bank.line;
  const length = line[line.length - 1][2];
  let k = 1;
  return (f: number): Point => {
    const m = length * f;
    while (k + 1 < line.length && m > line[k][2]) k++;
    const [x, z, u] = line[k - 1],
      [dx, dz, v] = line[k];
    const t = (m - u) / (v - u);
    return {
      x: ((x + (dx - x) * t) / 128 - b.ox) * 69,
      z: ((z + (dz - z) * t) / 128 - b.oz) * 69,
      y: levelAt(bank, m),
    };
  };
}

// Match the lane page window used for background triangles. Batch
// origin is the minimum X/Z corner of cell 0.
const onScreen = (p: Point) =>
  Math.abs(Math.floor(p.x / 69)) <= 5 && Math.abs(Math.floor(p.z / 69)) <= 5;

// The single, route-oriented strip of asphalt through a median stops
// at the first turn. Its supporting earth continues, even next to a
// crosswalk. Connect only the two verified halves of one formation.
// The open edges end under the two carriageways, below any paint.
export function medianBed(batch: Details, near: Iterable<Segment>) {
  const seen = new Set<Formation>();
  let count = 0;
  for (const e of near) {
    const path = e[8]?.bank;
    if (!path || seen.has(path)) continue;
    const mate = otherBank(path);
    if (!mate) continue;
    seen.add(path);
    seen.add(mate);
    const a = path.end ? path : mate,
      b = path.end ? mate : path;
    const ends = new Set<number>();
    for (const bank of [a, b]) {
      const length = bank.line[bank.line.length - 1][2];
      for (const [, , m] of bank.line) ends.add(m / length);
    }
    const span = a.line[a.line.length - 1][2];
    const left = trace(a, batch),
      right = trace(b, batch);
    let previous = -1,
      from = 0;
    for (const to of [...ends].sort((x, y) => x - y)) {
      const n = Math.max(1, Math.ceil(((to - from) * span) / 5));
      for (let i = 1; i <= n; i++) {
        const f = from + ((to - from) * i) / n;
        const l = left(f),
          r = right(f);
        const d = Math.hypot(l.x - r.x, l.z - r.z);
        if (
          d < 7 ||
          d > 17 ||
          Math.abs(l.y - r.y) > 0.25 ||
          !onScreen(l) ||
          !onScreen(r)
        ) {
          previous = -1;
          continue;
        }
        const at = batch.position.length / 3;
        for (const p of [l, r]) batch.vertex(p.x, p.y - 0.169, p.z, 0x887d63);
        batch.soil.push(at);
        if (previous >= 0) {
          batch.strip(previous, at, 2);
          count++;
        }
        previous = at;
      }
      from = to;
    }
  }
  return count;
}

type End = { path: Formation; m: number };
function port(node: Node) {
  const e = node.links.find((l) => l.fill);
  if (!e?.fill) return;
  return { path: e.fill.bank, m: e.a === node ? e.fill.start : e.fill.end };
}

// Only pave between matched painted crossings if there is also a
// real same-level road joining these very carriageways between them.
// This filler has no markings and never becomes part of the network.
export function pavedMedians(graph: Graph, drawn: Set<Link>) {
  const corners = new Map<
    Formation,
    { x: number; z: number; open: boolean }[]
  >();
  function add(a: End | undefined, b: End | undefined, open: boolean) {
    if (!a || !b || otherBank(a.path) !== b.path) return;
    if (!a.path.end) [a, b] = [b, a];
    const row = { x: a.m, z: b.m, open };
    const list = corners.get(a.path);
    if (list) list.push(row);
    else corners.set(a.path, [row]);
  }
  for (const { a, b } of graph.paint.spans)
    if (a.links.some((e) => drawn.has(e)) && b.links.some((e) => drawn.has(e)))
      add(port(a), port(b), false);
  if (!corners.size) return [];
  for (const e of drawn)
    if (
      !e.fill &&
      !e.structure &&
      !e.detail?.layer &&
      !(e.bits & (BRIDGE | UNPAVED)) &&
      e.kind < 10 &&
      e.metres >= 7 &&
      e.metres <= 17
    )
      add(port(e.a), port(e.b), true);
  const out: [Point, Point][][] = [];
  for (const [a, list] of corners) {
    const b = otherBank(a)!;
    const marks = list.filter((k) => !k.open).sort((u, v) => u.x - v.x);
    for (let i = 1; i < marks.length; i++) {
      const u = marks[i - 1],
        v = marks[i];
      const dx = v.x - u.x,
        dz = v.z - u.z;
      if (
        dx < 10 ||
        dx > 55 ||
        Math.abs(dx - dz) > 3 ||
        !list.some(
          (k) => k.open && k.x > u.x && k.x < v.x && k.z > u.z && k.z < v.z,
        )
      )
        continue;
      const axis = { ox: 0, oz: 0 },
        left = trace(a, axis),
        right = trace(b, axis);
      const n = Math.ceil(Math.max(dx, dz) / 3);
      const strip: [Point, Point][] = [];
      for (let j = 0; j <= n; j++) {
        const l = left((u.x + (dx * j) / n) / a.line[a.line.length - 1][2]);
        const r = right((u.z + (dz * j) / n) / b.line[b.line.length - 1][2]);
        if (Math.abs(l.y - r.y) > 0.24) break;
        strip.push([l, r]);
      }
      if (strip.length === n + 1) out.push(strip);
    }
  }
  return out;
}
