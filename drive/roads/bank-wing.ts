// A verified independent bridge sidewalk can meet the road bank
// before the first crossing used by pathBeds. Cover just the side
// between those two real surfaces, never a continuation past a fork.
import type { BufferGeometry } from "three";
import type { Details } from "./details.ts";
import type { Station } from "./openings.ts";
import type { Segment } from "./network.ts";
import type { Formation } from "./formations.ts";
import { levelAt, type Span } from "./spans.ts";
import { BRIDGE } from "../street-profile.ts";
import { bearing } from "./grades.ts";
import { footway } from "./span-footways.ts";
import links from "./span-footways.json" with { type: "json" };

type Height = (x: number, z: number) => number;
type Point = {
  x: number;
  z: number;
  y: number;
  apron?: number;
  axis?: Station;
};

// Input positions are in world units. The two centre lines are in
// network units with their own stationing in metres.
function project(line: number[][], p: Point) {
  let near = Infinity,
    x = 0,
    z = 0,
    m = 0;
  for (let j = 1; j < line.length; j++) {
    const [a, b, h] = line[j - 1],
      [u, v, H] = line[j],
      dx = u - a,
      dz = v - b;
    if (!dx && !dz) continue;
    const t = Math.max(
      0,
      Math.min(
        1,
        ((p.x * 128 - a) * dx + (p.z * 128 - b) * dz) / (dx * dx + dz * dz),
      ),
    );
    const px = (a + dx * t) / 128,
      pz = (b + dz * t) / 128;
    const r = Math.hypot(px - p.x, pz - p.z) * 69;
    if (r < near) {
      near = r;
      x = px;
      z = pz;
      m = h + t * (H - h);
    }
  }
  return { x, z, m, d: near };
}

function bed(
  b: Details,
  points: Point[],
  bank: Formation,
  span: Span,
  height: Height,
) {
  const far = bank.to === span.way;
  const side = far ? 1 - bank.end : bank.end;
  const arm = links.find((x) => x.road === span.way)?.wings?.[side];
  if (!arm) return;
  // Keep short and through trips on the original observations.
  // The extra 16 m only carry the slope of a long local approach.
  const long = points.some(
    (p) =>
      (p.apron ?? 0) > 32 &&
      Math.hypot(p.x - arm[0][0] / 128, p.z - arm[0][1] / 128) < 1,
  );
  const reach = long ? 64 : 48;
  const line = long ? arm : arm.filter((q) => q[2] <= 48);
  // An intervening bank can be stored on the neighbouring bridge.
  // Work outwards from this bearing and never cover an existing path bed.
  const total = bank.line[bank.line.length - 1][2];
  const paths = bank.paths;
  const lastPath = paths?.[paths.length - 1];
  const stop = far ? lastPath?.[lastPath.length - 1] : paths?.[0][0];
  const limit = stop ? (far ? total - stop[2] : stop[2]) : Infinity;
  if (limit < 24) return;
  const rows = [];
  const [x, z] = line[0];
  const end = side ? span.line[span.line.length - 1][2] : 0;
  const first: Point = {
    x: x / 128,
    z: z / 128,
    y: levelAt(span, end) + 0.017,
  };
  const all = [first, ...points];
  const target =
    stop && limit <= reach
      ? {
          x: stop[0] / 128,
          z: stop[1] / 128,
          y: levelAt(bank, stop[2]) - 0.018,
        }
      : undefined;
  if (target) all.push(target);
  for (const p of all) {
    if (Math.abs(p.x - x / 128) > 1 || Math.abs(p.z - z / 128) > 1) continue;
    const path = project(line, p);
    if (
      p.apron === undefined
        ? path.d > 0.22
        : Math.abs(p.apron - path.m) > 0.32 || path.d > 1.2
    )
      continue;
    const q = project(bank.line, p);
    const m = far ? total - q.m : q.m;
    // A widened stopping bay bends away from the road, then comes
    // back. Both stations must still place us at the same bay.
    if (
      m > Math.min(reach, limit + 0.06) ||
      q.d < span.section[0] * 0.5 + 1.55 ||
      q.d > 9.2 ||
      Math.abs(m - path.m) > 1
    )
      continue;
    // Only consecutive samples along the walking side can carry it.
    // Do not connect a crossing or a different layer.
    if (
      p.axis &&
      Math.abs((q.x - p.x) * p.axis.dx + (q.z - p.z) * p.axis.dz) * 69 >
        0.6 * q.d
    )
      continue;
    const y = levelAt(bank, q.m);
    // The return can descend faster than the raised roadway, but
    // still follows the same unbranched path and its actual samples.
    if (Math.abs(y - p.y) > (m <= 36 ? 2.1 : 3.2 + Math.max(0, m - 48) * 0.12))
      continue;
    rows.push({ p, q, m, y });
  }
  if (rows.length < 2 || rows[0].p !== first) return;
  rows.sort((a, b) => a.m - b.m);
  const chain: typeof rows = [];
  for (const row of rows) {
    const prior = chain[chain.length - 1];
    if (prior && row.m - prior.m < 0.32) {
      if (row.p === target) chain[chain.length - 1] = row;
      continue;
    }
    if (prior && row.m - prior.m > 7) {
      // Walk aprons up to 8 m use only two deck sections.
      if (
        prior.m > 0.05 ||
        row.m > 8.25 ||
        !rows.some(
          (r) => r.p.apron !== undefined && Math.abs(row.m - r.m) < 0.18,
        )
      )
        break;
    }
    chain.push(row);
  }
  if (chain.length < 2) return;
  const terminal = chain[chain.length - 1],
    endM = terminal.m;
  const join = terminal.p === target;
  const floor = Math.min(
    terminal.p.y - 0.6,
    terminal.y - 0.6,
    height(
      (terminal.p.x + terminal.q.x) / 2,
      (terminal.p.z + terminal.q.z) / 2,
    ) *
      69 -
      0.32,
  );
  // Include the last apron row even where the ribbon tip has
  // displaced it in the chain. Pass the joint by three walking
  // samples before returning the landward end to the ground.
  let shoulder = 37;
  for (const row of rows)
    if (row.p.apron !== undefined && row.m <= endM + 0.32)
      shoulder = Math.max(shoulder, row.m + 4.5);
  let last = -1;
  for (const { p, q, m, y } of chain) {
    const near = {
      x: p.x,
      z: p.z,
      nx: ((q.x - p.x) * 69) / q.d,
      nz: ((q.z - p.z) * 69) / q.d,
    };
    // The two outer vertices are tucked under the existing walking
    // and road meshes. Their retaining walls already close the sides.
    // At the landward end blend back into the local ground.
    // Clear the entire flared bay and its return before descending.
    // Ground-only trips can already be well below the bank. Expose
    // the existing wall there instead of a near-vertical wedge.
    const t = join
      ? 0
      : Math.max(0, (m - shoulder) / Math.max(10, endM - shoulder));
    const sink = (h: number) => h + t * Math.min(0, floor - h);
    const edge = q.d - span.section[0] * 0.5;
    const upper = Math.min(y - 0.16, p.y - 0.15 + (edge - 0.99) * 0.71);
    const profile: [number, number, number][] = [
      [0.34, sink(p.y - 0.18), 0x73716b],
      [1.11, sink(p.y - 0.15), 0x858581],
      [edge + 0.12, sink(upper), 0x696b67],
    ];
    const k = b.row(near, 0, profile);
    // Use the same aggregate and transverse joints as the approach.
    b.walkEnds.push(k, m, 0, k + 1, m, 0.77, k + 2, m, edge - 0.22);
    if (last >= 0) b.strip(last, k, 3);
    if (m === endM && t < 1) {
      const bottom = b.row(
        near,
        0,
        profile.map(([x]) => [x, floor, 0x514d48]),
      );
      b.strip(k, bottom, 3);
    }
    last = k;
  }
}
export function walkBank(
  b: Details,
  g: BufferGeometry,
  samples: Station[],
  near: Iterable<Segment>,
  begin: number,
  height: Height,
) {
  const spans = new Set<Span>();
  for (const s of samples) {
    if (s.onWalkway?.span.pair) spans.add(s.onWalkway.span);
    if (s.index !== 0 && s.index !== g.attributes.position.count / 2 - 1)
      continue;
    const tip = bearing(g, s.index);
    if (
      tip?.path &&
      tip.span.pair &&
      (b.walkEnds.length > begin || (tip.walkDistance ?? 0) <= 0)
    )
      spans.add(tip.span);
  }
  if (!spans.size) return;
  // Some causeways are several kilometres long. A visible edge
  // at the other bridge must never enable this end of the bank.
  const starts = new Set<Formation>(),
    ends = new Set<Formation>();
  for (const e of near) {
    const f = e[8];
    if (!f) continue;
    const total = f.bank.line[f.bank.line.length - 1][2];
    if (Math.min(f.start, f.end) === 0) starts.add(f.bank);
    if (Math.max(f.start, f.end) === total) ends.add(f.bank);
  }
  if (!starts.size && !ends.size) return;
  const pts: Point[] = [];
  for (const s of samples)
    if (
      s.width < 2.6 &&
      !s.onWalkway &&
      !s.span &&
      !s.bankPath &&
      !(s.bits & BRIDGE) &&
      !g.userData.under?.[s.index] &&
      !s.link?.detail?.layer
    )
      pts.push({
        x: s.x,
        z: s.z,
        y: g.attributes.position.getY(s.index * 2) * 69,
        axis: s,
      });
  // Each dry apron built by joint contributes its two top corners.
  // Recover the real centre and longitudinal grade, including any
  // sub-metre overlap into the ribbon, before adding our own UVs.
  for (let i = begin; i < b.walkEnds.length; i += 6) {
    const k = b.walkEnds[i] * 3;
    const p = b.position;
    pts.push({
      x: b.ox + (p[k] + p[k + 3]) / 138,
      z: b.oz + (p[k + 2] + p[k + 5]) / 138,
      apron: b.walkEnds[i + 1],
      y: p[k + 1],
    });
  }
  for (const span of spans) {
    if (!footway(span)) continue;
    for (const bank of starts)
      if (span.banks?.includes(bank)) bed(b, pts, bank, span, height);
    for (const bank of ends)
      if (bank.to === span.way) bed(b, pts, bank, span, height);
  }
}
