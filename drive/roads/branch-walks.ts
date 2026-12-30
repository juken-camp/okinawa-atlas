import type { BufferGeometry } from "three";
import type { Area } from "../road-areas.ts";
import { BRIDGE, NO_WALK, UNPAVED } from "../street-profile.ts";
import type { Details } from "./details.ts";
import { wallLimits } from "./facades.ts";
import { otherEnd, type Graph, type Link, type Node } from "./network.ts";
import type { Station } from "./openings.ts";
import { sectionOutline } from "./outline.ts";
import { sideSections, type SideSegment } from "./sidewalks.ts";

export type MarginInput = {
  graph: Graph;
  areas: Area[];
  sides: SideSegment[];
  margins: Map<Link, number[]>;
};
const step = 1.52;
type Edge = { m: number; half: number; h: number };
type Row = Edge & {
  x: number;
  z: number;
  nx: number;
  nz: number;
  link: Link;
  bits: number;
  width: number;
  distance: number;
  line: SideSegment;
  extra: boolean;
  supported?: boolean;
  bend?: boolean;
  soil: number;
  collarDrop: number;
  drop: number;
  code: number;
  side: number;
  outside: number;
  lift: number;
};

// Follow a recorded arm away from a real node on the route. A crossing
// or change of tags can split the way at a two-arm bend. Do not jump
// onto a different street by proximity or traverse another junction.
function approaches(
  samples: Station[],
  margins: MarginInput["margins"],
  ox: number,
  oz: number,
) {
  const arms = new Set<Link>(),
    visited = new Set<Node>();
  function follow(q: Node, e: Link, metres = 0) {
    if (
      arms.has(e) ||
      !margins.has(e) ||
      e.bits & (BRIDGE | NO_WALK | UNPAVED) ||
      metres > 62 ||
      e.width < 3.6 ||
      e.width > 15
    )
      return;
    arms.add(e);
    const far = otherEnd(e, q);
    if (far.links.length === 2) {
      const next = far.links[0] === e ? far.links[1] : far.links[0];
      const sign = (e.a === far) === (next.a === far) ? -1 : 1;
      if ((e.dx * next.dx + e.dz * next.dz) * sign > 0.94)
        follow(far, next, metres + e.metres);
    }
  }
  for (const s of samples) {
    if (!s.link || s.link.detail?.layer || s.span || s.bits & BRIDGE) continue;
    for (const p of [s.link.a, s.link.b]) {
      if (
        p.links.length < 3 ||
        visited.has(p) ||
        (p.x - s.x) ** 2 + (p.z - s.z) ** 2 > (4 / 69) ** 2 ||
        (p.x - ox) ** 2 + (p.z - oz) ** 2 > 4.5 ** 2
      )
        continue;
      visited.add(p);
      for (const e of p.links) follow(p, e);
    }
  }
  return arms;
}

// Recover the finished outer edge after projection, roadbed subdivision
// and hinge fitting. A nominal half-width alone misses the bevel on bends.
function lip(g: BufferGeometry, e: Link, [first, end]: number[], side: number) {
  const p = g.attributes.position,
    a = g.attributes.carriage;
  const points: Edge[] = [];
  for (let i = first; i < end; i++) {
    if (Math.abs(a.getX(i) * side - a.getZ(i)) > 0.001) continue;
    const x = (p.getX(i) - e.a.x) * 69,
      z = (p.getZ(i) - e.a.z) * 69;
    points.push({
      m: x * e.dx + z * e.dz,
      half: side * (x * e.dz - z * e.dx),
      h: p.getY(i) * 69,
    });
  }
  points.sort((a, b) => a.m - b.m);
  return points;
}

function traces(
  g: BufferGeometry,
  e: Link,
  side: number,
  range: number[],
  read: ReturnType<typeof sideSections>,
  out: Row[],
) {
  const edge = lip(g, e, range, side);
  const nx = e.dz,
    nz = -e.dx;
  for (let j = 1; j < edge.length; j++) {
    const a = edge[j - 1],
      b = edge[j];
    const n = Math.ceil((b.m - a.m) / step);
    for (let i = j === 1 ? 0 : 1; i <= n; i++) {
      const f = i / n,
        m = a.m + f * (b.m - a.m),
        half = a.half + f * (b.half - a.half);
      if (m < -1.3 || m > e.metres + 1.3 || half < 1.42) continue;
      const x = e.a.x + (e.dx * m) / 69,
        z = e.a.z + (e.dz * m) / 69;
      const section = { x, z, nx, nz, link: e, bits: e.bits, width: 2 * half };
      const hit = read(
        {
          ...section,
          sideL: e.detail?.left ?? 0,
          sideR: e.detail?.right ?? 0,
        },
        true,
      )[side === 1 ? "l" : "r"];
      if (!hit || hit.distance > 8.64) continue;
      const row = {
        ...section,
        side,
        m,
        half,
        h: a.h + (b.h - a.h) * f,
        distance: hit.distance,
        line: hit.line,
        extra: hit.angled || hit.distance > 8.04 || hit.distance - half > 5.1,
        soil: 0,
        collarDrop: 0,
        drop: 0,
        code: hit.code,
        outside: 0,
        lift: 0,
      };
      out.push(row);
    }
  }
}

// The active walk can itself follow the separately mapped footway.
// Leave the full ribbon clear, including offset shoulders and the
// inside of turns. Testing a lane count or a road centre misses both.
function reservation(samples: Station[]) {
  const index = new Map<number, Station[]>();
  const key = (x: number, z: number) =>
    Math.floor(x * 4) * 65536 + Math.floor(z * 4);
  for (const q of samples) {
    const k = key(q.x, q.z);
    let group = index.get(k);
    if (!group) index.set(k, (group = []));
    group.push(q);
  }
  return (s: Row, outer: number) => {
    const radius = (s.half + outer) / 2;
    const k = key(
      s.x + (s.nx * s.side * radius) / 69,
      s.z + (s.nz * s.side * radius) / 69,
    );
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const group = index.get(k + i * 65536 + j);
        if (!group) continue;
        for (const q of group) {
          const dx = (s.x - q.x) * 69,
            dz = (s.z - q.z) * 69;
          const x = dx * q.nx + dz * q.nz,
            z = dz * q.nx - dx * q.nz;
          const v = s.side * (s.nz * q.nx - s.nx * q.nz),
            u = s.side * (s.nx * q.nx + s.nz * q.nz);
          let lo = s.half,
            hi = outer;
          const span = 1.08;
          if (Math.abs(v) < 0.00001) {
            if (Math.abs(z) > span) continue;
          } else {
            const a = (-span - z) / v,
              b = (span - z) / v;
            lo = Math.max(lo, Math.min(a, b));
            hi = Math.min(hi, Math.max(a, b));
            if (lo > hi) continue;
          }
          const a = x + lo * u,
            b = x + hi * u;
          if (
            Math.min(a, b) < q.width * 0.5 + q.vergeL + 0.08 &&
            Math.max(a, b) > -q.width * 0.5 - q.vergeR - 0.08
          )
            return true;
        }
      }
    return false;
  };
}

function fit(
  s: Row,
  wall: number,
  { graph, areas }: MarginInput,
  height: (x: number, z: number) => number,
  shore?: (x: number, z: number) => number,
) {
  const { x, z, side, nx, nz, distance: d, link: e, half, h } = s;
  const measured = s.code >> 8;
  const w = measured
    ? measured / 20
    : Math.max(0.63, Math.min(1.16, (d - half) * 0.65 + 0.53));
  let outside = d + w;
  const envelope = sectionOutline(areas, s);
  if (envelope) {
    const span = side > 0 ? envelope.left : envelope.right;
    if (span <= 10 && Math.abs(span - d) < 2.55) {
      if (span < d - 0.24) return;
      outside = Math.max(d + 0.12, span);
    }
  }
  outside = Math.min(outside, wall - 0.12);
  if (
    outside < d + (s.extra ? -1.05 : s.bend ? -0.34 : 0.08) ||
    outside - half < 0.72 ||
    d > half + 5.58
  )
    return;
  const ax = x + (nx * side * outside) / 69,
    az = z + (nz * side * outside) / 69;
  // Never lay a walk across an intervening access road, counterpart
  // carriageway or the mouth of another branch.
  if (
    graph.nearLane(
      (x + (nx * side * half) / 69 + ax) / 2,
      (z + (nz * side * half) / 69 + az) / 2,
      (outside - half) / 2 + 0.14,
      (q) =>
        q !== e &&
        !(q.bits & BRIDGE) &&
        !q.detail?.layer &&
        !q.detail?.foot &&
        !(
          [q.a, q.b].some(
            (n) => n.links.length === 2 && (n === e.a || n === e.b),
          ) && Math.abs(q.dx * e.dx + q.dz * e.dz) > 0.94
        ),
    )
  )
    return;
  const ground = height(ax, az) * 69;
  if (ground > h + 0.1 || ground < h - 0.72 || (shore && shore(ax, az) > -0.2))
    return;
  s.outside = outside;
  s.soil = ground;
  let lift = 0.144;
  const mark = graph.paint.along(e, s.m);
  if (mark) {
    const away = 69 * Math.abs((mark.x - x) * e.dx + (mark.z - z) * e.dz);
    lift = 0.019 + 0.125 * Math.min(1, Math.max(0, (away - 1.65) / 2));
  }
  s.lift = lift;
}

function inside(s: Row, setback: boolean) {
  return setback
    ? Math.max(
        s.half + 0.24,
        Math.min(s.distance - 1.3, s.outside - 1.12, s.half + 2.75),
      )
    : s.half;
}
// Keep the exact outer edge, curb and road attachment within 25 mm
// horizontally and 6 mm vertically. Knots depend on the map, not the
// viewing distance. Do not decimate across the ends of ramps.
function spans(
  rows: Row[],
  lo: number,
  hi: number,
  collar: boolean,
  height: (x: number, z: number) => number,
) {
  const start = rows[lo].m,
    end = rows[hi - 1].m;
  const lip = (s: Row) => inside(s, collar);
  const out = [lo];
  for (let k = lo; k < hi; k++) {
    const q = rows[k];
    const edge = Math.min(q.m - start, end - q.m);
    q.lift = Math.min(q.lift, 0.02 + 0.06 * edge);
    // Ease the outside into the ground at an ungraded end. The lip
    // at the carriageway follows the road, including on the uphill side.
    const ramp = Math.max(0, 1 - edge / 4.6);
    if (collar && ramp > 0) {
      const v = (lip(q) * q.side) / 69;
      const ground = 69 * height(q.x + q.nx * v, q.z + q.nz * v);
      q.collarDrop =
        Math.max(
          0,
          Math.min(
            q.h - ground - 0.021,
            q.h - q.soil - 0.021,
            (lip(q) - q.half - 0.04) * 0.111,
          ),
        ) * ramp;
    }
    q.drop = Math.min(
      0.113 * (q.outside - lip(q) - 0.25) * ramp,
      Math.max(0, (q.h - q.soil - 0.004) * ramp - q.collarDrop),
    );
    const room = Math.max(
      0,
      q.outside - Math.max(lip(q) + 0.82, q.distance + 0.12),
    );
    q.outside -= Math.min(0.32, room) * Math.max(0, 1 - edge / 1.2);
  }
  for (let a = lo; a < hi - 1; ) {
    const p = rows[a];
    let end = a + 1;
    for (let b = a + 2; b < hi && rows[b].m - p.m < 12; b++) {
      const q = rows[b];
      let ok = true;
      for (let k = a + 1; k < b; k++) {
        const s = rows[k];
        const t = (s.m - p.m) / (q.m - p.m);
        const d = (a: number, b: number, c: number) =>
          Math.abs(b - a - t * (c - a));
        if (
          d(p.h, s.h, q.h) > 0.005 ||
          d(p.lift, s.lift, q.lift) > 0.004 ||
          d(p.drop, s.drop, q.drop) > 0.009 ||
          d(p.collarDrop, s.collarDrop, q.collarDrop) > 0.006 ||
          d(p.half, s.half, q.half) > 0.006 ||
          d(p.outside, s.outside, q.outside) > 0.021 ||
          d(lip(p), lip(s), lip(q)) > 0.021
        ) {
          ok = false;
          break;
        }
      }
      if (!ok) break;
      end = b;
    }
    out.push(end);
    a = end;
  }
  return out;
}

// A plain mineral return at an exposed slab end. Continue the lower
// layer, not the raised kerb, using the same length scale as a set-back
// walk. Close both sides of the wedge even where the ground falls away.
function apron(
  batch: Details,
  s: Row,
  dir: number,
  collar: boolean,
  graph: Graph,
  busy?: ReturnType<typeof reservation>,
  shore?: (x: number, z: number) => number,
) {
  const { link: e, m, h, outside, half, side } = s;
  // Terrain along the road may have been cut below its incoming DEM
  // sample. Provision a toe even on raw uphill ground. At a plain
  // two-arm bend the other reach is the same carriageway. Keep the
  // inside of the bank outside *both* edges, including on the bend.
  const distance = dir < 0 ? m : e.metres - m;
  const node = dir < 0 ? e.a : e.b;
  const next =
    node.links.length === 2 ? node.links.find((v) => v !== e) : undefined;
  const bend = next ? Math.abs(e.dx * next.dz - e.dz * next.dx) : Infinity;
  const same =
    next &&
    !next.fill &&
    !next.structure &&
    !next.detail?.layer &&
    !(next.bits & BRIDGE) &&
    next.kind === e.kind &&
    next.metres > 1.6 &&
    (e.dx * next.dx + e.dz * next.dz) * (next.a === node ? 1 : -1) * dir > 0.97
      ? next
      : undefined;
  const width = outside - half;
  const parts = Math.ceil(width / 1.25);
  const free = (reach: number) => {
    if (!same && reach + 0.08 > distance) return false;
    const dx = (e.dx * dir * reach) / 69,
      dz = (e.dz * dir * reach) / 69;
    const x = s.x + dx,
      z = s.z + dz;
    if (busy?.({ ...s, x, z }, outside)) return false;
    const radius = Math.hypot(reach, width / parts) * 0.5 + 0.08;
    for (let i = 0; i < parts; i++) {
      const d = (side * (half + ((i + 0.5) * width) / parts)) / 69;
      const a = x + s.nx * d,
        b = z + s.nz * d;
      if (shore && shore(a, b) > -0.5) return false;
      if (
        graph.nearLane(
          a - dx * 0.5,
          b - dz * 0.5,
          radius,
          (q) =>
            q !== e &&
            q !== same &&
            !q.detail?.foot &&
            !q.detail?.layer &&
            !(q.bits & BRIDGE),
        )
      )
        return false;
    }
    return true;
  };
  const reach = [1.45, 1.08, 0.74, 0.45].find(free);
  if (!reach) return;
  const lip = inside(s, collar);
  const inner = same
    ? Math.max(
        half + 0.035,
        same.width * 0.5 + 0.045 + Math.max(0, reach - distance) * bend,
      )
    : half + 0.035;
  if (inner + 0.09 > (collar ? lip : outside)) return;
  const breaks = [
    [inner, 0],
    ...(collar ? [[lip, s.collarDrop]] : []),
    [outside, s.drop + s.collarDrop],
  ];
  const axis = { x: s.x, z: s.z, nx: s.nx, nz: s.nz };
  let prev = -1;
  const count = breaks.length + 2;
  for (const [a, d] of [
    [0, 0.004],
    [reach * 0.55, 0.004 + 0.09 * reach * 0.55],
    [reach, 0.004 + 0.22 * reach],
  ]) {
    const row = batch.row(
      axis,
      h,
      [
        [inner * side, -0.84, 0x645e54],
        ...breaks.map(([u, fall]): [number, number, number] => [
          u * side,
          -d - fall,
          0x908774,
        ]),
        [outside * side, -0.84, 0x665f55],
      ],
      dir * a,
    );
    for (let j = 0; j < count; j++) {
      const [u] = breaks[Math.max(0, Math.min(breaks.length - 1, j - 1))];
      batch.walkEnds.push(row + j, m + dir * a, Math.min(7, u - inner));
    }
    if (prev !== -1) batch.strip(prev, row, count);
    prev = row;
  }
  batch.cap(prev, count);
}
function build(
  batch: Details,
  rows: Row[],
  lo: number,
  hi: number,
  height: (x: number, z: number) => number,
  graph: Graph,
  busy?: ReturnType<typeof reservation>,
  shore?: (x: number, z: number) => number,
) {
  const start = rows[lo].m,
    end = rows[hi - 1].m;
  if (end - start < 3.95) return 0;
  // Use a flush, unmarked strip on the road side of a set-back walk.
  // Select by the whole run so that reversing the stored way cannot
  // switch the profile at a borderline edge.
  let least = Infinity,
    total = 0;
  for (let k = lo; k < hi; k++) {
    const gap = rows[k].distance - rows[k].half;
    least = Math.min(least, gap);
    total += gap;
  }
  const collar = least > 2 && total > 2.65 * (hi - lo);
  // Keep the surface type constant over the run. Unknown sections
  // use the ordinary walk finish. No tactile or lane markings are inferred.
  const material = rows[lo].code & 7;
  const band =
    material === 5 ? 48 : material === 4 ? 40 : material === 3 ? 32 : 24;
  let previous = -1;
  for (const i of spans(rows, lo, hi, collar, height)) {
    const s = rows[i];
    const { m, half, side, h } = s;
    const lip = inside(s, collar);
    const y = s.lift;
    const v = lip * side,
      d = (lip + 0.178) * side,
      extent = side * s.outside;
    const axis = { x: s.x, z: s.z, nx: s.nx, nz: s.nz };
    if (collar) {
      const j = batch.row(axis, h, [
        [(half - 0.005) * side, -0.84, 0x645d50],
        [(half - 0.005) * side, -0.013, 0x817967],
        [(half + 0.04) * side, 0.002, 0x827e72],
        [v, 0.01 - s.collarDrop, 0x68665e],
        [v, -0.84, 0x665f55],
      ]);
      batch.walks.push(j, m, lip - half + 0.005, 8);
      if (previous >= 0) batch.strip(previous - 5, j, 5);
      if (i === lo || i === hi - 1) batch.cap(j, 5);
    }
    const k = batch.row(axis, h - s.collarDrop, [
      [v, -0.84, 0x686355],
      [v, 0, 0x787365],
      [v, y - 0.017, 0x908b80],
      [v + 0.02 * side, y, 0xaca997],
      [d - 0.018 * side, y, 0xa7a396],
      [d, Math.max(0.002, Math.min(0.043, y - 0.012)), 0x787668],
    ]);
    batch.kerbs.push(k, m);
    const flat = Math.min(0.056, y - 0.004);
    const p = batch.row(axis, h - s.collarDrop, [
      [d, -0.84, 0x685d56],
      [d, flat - 0.017, 0xb4aca0],
      [d + 0.045 * side, flat, 0xc8c1b5],
      [extent, flat - 0.004 - s.drop, 0xc8c1b5],
      [extent, -0.84, 0x7c7265],
    ]);
    batch.walks.push(p, m, s.outside - lip - 0.178, band);
    if (previous >= 0) {
      batch.strip(previous, k, 6);
      batch.strip(previous + 6, p, 5);
    }
    if (i === lo || i === hi - 1) {
      batch.cap(p, 5);
      batch.cap(k, 6);
    }
    previous = k;
  }
  apron(batch, rows[lo], -1, collar, graph, busy, shore);
  apron(batch, rows[hi - 1], 1, collar, graph, busy, shore);
  return end - start;
}
function sharesEnd(a: SideSegment, b: SideSegment) {
  if (a === b) return true;
  for (const u of [0, 1])
    for (const v of [0, 1])
      if (a.x + a.u * u === b.x + b.u * v && a.z + a.v * u === b.z + b.v * v)
        return true;
  return false;
}
// Follow a flared return only if it is the same mapped trace as a
// straight, parallel walk. An oblique path alone is never enough.
function anchors(all: Row[], lo: number, hi: number) {
  let found = false;
  for (let i = lo; i < hi; ) {
    const p = all[i];
    if (p.extra) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < hi && !all[j].extra) j++;
    if (all[j - 1].m - p.m >= (p.distance - p.half > 2.95 ? 8 : 4.6)) {
      found = true;
      // Never permit a long oblique path to enter another street. A
      // flare is restricted to the ends of an observed straight run.
      for (let k = i - 1; k >= lo && all[k].extra && p.m - all[k].m <= 15; k--)
        all[k].supported = true;
      for (
        let k = j;
        k < hi && all[k].extra && all[k].m - all[j - 1].m <= 15;
        k++
      )
        all[k].supported = true;
    }
    i = j;
  }
  return found;
}
export function branchWalks(
  batch: Details,
  g: BufferGeometry,
  samples: Station[],
  input: MarginInput,
  walls: number[][],
  height: (x: number, z: number) => number,
  shore?: (x: number, z: number) => number,
) {
  const { margins, sides } = input;
  const read = sideSections(sides);
  const from = batch.faces.length;
  const all: Row[] = [];
  for (const e of approaches(samples, margins, batch.ox, batch.oz)) {
    for (const side of [1, -1]) traces(g, e, side, margins.get(e)!, read, all);
  }
  const busy = all.length ? reservation(samples) : undefined;
  const limits = wallLimits(all, walls, step, 10.3);
  let runs = 0,
    metres = 0;
  const join = (a: Row, b: Row) =>
    b.link === a.link &&
    b.side === a.side &&
    (b.code & 7) === (a.code & 7) &&
    b.m - a.m <= step + 0.002 &&
    (a.extra || b.extra
      ? sharesEnd(a.line, b.line) &&
        Math.abs(a.distance - b.distance) <= 0.59 * (b.m - a.m) + 0.11
      : Math.abs(a.distance - b.distance) < 0.63);
  for (let first = 0, last = 0; first < all.length; first = last) {
    for (
      last = first + 1;
      last < all.length && join(all[last - 1], all[last]);
      last++
    );
    if (!anchors(all, first, last)) continue;
    for (let j = first; j < last; j++) {
      const s = all[j];
      if (s.extra && !s.supported) continue;
      s.bend =
        (j > first && all[j - 1].supported) ||
        (j + 1 < last && all[j + 1].supported);
      fit(
        s,
        limits?.[s.side > 0 ? "left" : "right"][j] ?? Infinity,
        input,
        height,
        shore,
      );
      if (s.outside && busy?.(s, s.outside)) s.outside = 0;
    }
    for (let j = first; j < last; ) {
      if (!all[j].outside) {
        j++;
        continue;
      }
      const lo = j++;
      while (
        j < last &&
        all[j].outside &&
        Math.abs(all[j - 1].outside - all[j].outside) < 1.18
      )
        j++;
      const run = build(batch, all, lo, j, height, input.graph, busy, shore);
      if (run) {
        runs++;
        metres += run;
      }
    }
  }
  return { sections: all.length, runs, metres, from, to: batch.faces.length };
}
