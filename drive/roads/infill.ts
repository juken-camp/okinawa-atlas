import { earthworkFor } from "./earthwork-field.ts";
import { laybyEdges } from "./layby.ts";
import type { BufferGeometry } from "three";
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

// Only walking lines independently matched to a particular surveyed
// formation qualify. They need a bed even when that path is off the
// current route. Keep the fill below the road, driveways and markings.
type Height = (x: number, z: number) => number;
// Stop at the painted road edge. A shared walk node alone is not
// proof that the crossing and the driving mesh still match on this
// version of the lane page. Check both position and orientation.
function walkRamp(
  batch: Details,
  mesh: BufferGeometry,
  start: number,
  m: number,
  mid: [number, number, number],
  point: { x: number; z: number; nx: number; nz: number },
) {
  const { crossPaint: mark, position: v, carriage } = mesh.attributes;
  if (!mark || !carriage) return;
  const x = mid[0] / 128,
    z = mid[1] / 128;
  const ax = point.x,
    az = point.z,
    length = Math.hypot(ax - x, az - z);
  const dx = (ax - x) / length,
    dz = (az - z) / length;
  let nearest = 0.58,
    lip = -1;
  for (let i = 0; i < mark.count; i++) {
    if (
      Math.abs(mark.getX(i) - x) * 69 > 0.52 ||
      Math.abs(mark.getY(i) - z) * 69 > 0.52
    )
      continue;
    if (Math.abs(carriage.getX(i)) + 0.03 < carriage.getZ(i)) continue;
    const u = mark.getZ(i),
      w = mark.getW(i);
    const radius = Math.hypot(u, w);
    if (radius < 1 || Math.abs(u * dx + w * dz) > 0.19 * radius) continue;
    const sign = dx * w - dz * u > 0 ? 1 : -1;
    const d = Math.hypot(
      (v.getX(i) - mark.getX(i)) * 69 - w * sign,
      (v.getZ(i) - mark.getY(i)) * 69 + u * sign,
    );
    if (d < nearest) {
      nearest = d;
      lip = i;
    }
  }
  if (lip === -1) return;
  const run = ((ax - v.getX(lip)) * dx + (az - v.getZ(lip)) * dz) * 69;
  if (run < 0.15 || run > 7) return;
  const y = batch.position[3 * (start + 3) + 1],
    h = v.getY(lip) * 69;
  if (Math.abs(y - h) > 0.17 * run || Math.abs(y - h) > 0.36) return;
  // Last 45 cm tuck below the painted lane. Retain the original
  // measured path direction and slab phase up to that edge.
  const s = {
    ...point,
    x: ax - (dx * (run + 0.45)) / 69,
    z: az - (dz * (run + 0.45)) / 69,
  };
  const top = Math.min(y, h - 0.034);
  const end = batch.row(s, top, [
    [-1, -0.19, 0x827d6b],
    [-1, -0.017, 0xb8b3a5],
    [-0.955, 0, 0xc8c3b6],
    [1, 0, 0xc8c3b6],
    [1, -0.19, 0x8d8576],
  ]);
  // The walking ribbon uses the projected chainage, not the length
  // of the oblique return. Interpolate it at the tucked slab edge.
  const chain = m + (mid[2] - m) * ((run + 0.45) / (length * 69));
  batch.walks.push(end, chain, 2, 16);
  batch.walkLandings.push({
    x: (ax - batch.ox) * 69,
    z: (az - batch.oz) * 69,
    dx: -dx,
    dz: -dz,
    run,
    from: y,
    to: top,
  });
  batch.strip(start, end, 5);
  batch.cap(end, 5);
}

function pathBed(
  batch: Details,
  bank: Formation,
  height: Height,
  water?: Height,
  branches?: BufferGeometry,
  verge?: ReturnType<typeof laybyEdges>,
) {
  if (!bank.paths) return 0;
  const length = bank.line[bank.line.length - 1][2];
  const road = trace(bank, batch);
  let segments = 0;
  for (const line of bank.paths) {
    let previous = -1,
      joined = false;
    function finish() {
      if (joined) {
        batch.cap(previous, 8);
        batch.cap(previous + 8, 5);
      }
      previous = -1;
      joined = false;
    }
    for (let j = 1; j < line.length; j++) {
      const [x, z, m] = line[j - 1],
        [X, Z, M] = line[j];
      const count = Math.ceil((M - m) / 4.8);
      for (let i = j === 1 ? 0 : 1; i <= count; i++) {
        const t = i / count,
          chain = m + (M - m) * t;
        const q = road(chain / length);
        if (!onScreen(q)) {
          finish();
          continue;
        }
        const ax = (x + (X - x) * t) / 128,
          az = (z + (Z - z) * t) / 128;
        const dx = (ax - batch.ox) * 69 - q.x,
          dz = (az - batch.oz) * 69 - q.z;
        const d = Math.hypot(dx, dz);
        if (d > 8.6 || d < 2.1) {
          finish();
          continue;
        }
        const s = { x: ax, z: az, nx: dx / d, nz: dz / d };
        // A 2 m surface and 14 cm shoulder are estimates. The path, not
        // the shore raster, locates the crest. Taper the outer edge down
        // to the terrain without extending the slope out across the water.
        const outer = 1.14;
        const back = water ? -water(ax, az) - outer : 0;
        const ground =
          height(ax + (s.nx * outer) / 69, az + (s.nz * outer) / 69) * 69;
        const bankReach = Math.max(
          0.16,
          Math.min(2.6, back - 0.45, (q.y - ground) * 0.83),
        );
        const lip = verge?.(s, q.y, back + outer);
        const fit = lip?.fit ?? 0;
        const reach =
          bankReach + fit * ((lip?.width ?? 0) + 0.58 - outer - bankReach);
        const toe =
          height(
            ax + (s.nx * (outer + reach)) / 69,
            az + (s.nz * (outer + reach)) / 69,
          ) * 69;
        const drop = Math.max(0.48, q.y - Math.min(toe, ground) + 0.37);
        const inside = -d + 0.66;
        const low = -0.16 - 0.41 * drop;
        const bench = (0.54 + 0.46 * fit) * reach;
        const groundY = low + fit * ((lip?.rise ?? 0) - 0.18 - low);
        const first = batch.row(s, q.y, [
          [outer + reach, -drop, 0x515344],
          [outer + bench, groundY, 0x857f6e],
          [outer, -0.22, 0x8a8170],
          [outer - 0.06, -0.16, 0x756f5e],
          [inside, -0.16, 0x827760],
          [inside, -0.235, 0x776f5f],
          [inside, -0.16 - 0.41 * drop, 0x736a58],
          [inside, -drop, 0x535342],
          [-1, -0.182, 0x827d6b],
          [-1, -0.035, 0xb8b3a5],
          [-0.955, -0.018, 0xc8c3b6],
          [1, -0.018, 0xc8c3b6],
          [1, -0.182, 0x8d8576],
        ]);
        batch.banks.push(first);
        batch.walks.push(first + 8, chain, 2, 16);
        if (
          bank.entries &&
          branches &&
          ((j === 1 && i === 0) || (j === line.length - 1 && i === count))
        ) {
          const join = bank.entries.find(
            ([a, , b]) => a[2] === chain || b[2] === chain,
          );
          if (join) walkRamp(batch, branches, first + 8, chain, join[1], s);
        }
        if (previous >= 0) {
          if (!joined) {
            batch.cap(previous, 8);
            batch.cap(previous + 8, 5);
            joined = true;
          }
          batch.strip(previous, first, 8);
          batch.strip(previous + 8, first + 8, 5);
          segments++;
        }
        previous = first;
      }
    }
    finish();
  }
  return segments;
}
export function pathBeds(
  batch: Details,
  near: Iterable<Segment>,
  height: Height,
  water?: Height,
  branches?: BufferGeometry,
) {
  const seen = new Set<Formation>();
  let count = 0;
  let verge: ReturnType<typeof laybyEdges>;
  for (const e of near) {
    const bank = e[8]?.bank;
    if (!bank?.paths || seen.has(bank)) continue;
    seen.add(bank);
    if (branches && seen.size === 1)
      verge = laybyEdges(branches, earthworkFor(height)?.rise);
    count += pathBed(batch, bank, height, water, branches, verge);
  }
  return count;
}
