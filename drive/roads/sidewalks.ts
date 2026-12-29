import { BRIDGE, NO_WALK, UNPAVED } from "../street-profile.ts";
import type { Station } from "./openings.ts";
import type { Graph } from "./network.ts";
import { AREA } from "./width.ts";

// An observed pedestrian centreline. Never use it as a junction, lane
// count, road centre, permission to walk, or input to the route planner.
export type SideSegment = {
  x: number;
  z: number;
  u: number;
  v: number;
  code: number;
};
export function sideSegments(rows: number[][], left: number, top: number) {
  const out: SideSegment[] = [];
  for (const row of rows) {
    let x = left + row[1] / 256,
      z = top + row[2] / 256;
    for (let i = 3; i < row.length; i += 2) {
      const u = row[i] / 256,
        v = row[i + 1] / 256;
      out.push({ x, z, u, v, code: row[0] });
      x += u;
      z += v;
    }
  }
  return out;
}
type Trace = {
  distance: number;
  code: number;
  back: number;
  ahead: number;
  line: SideSegment;
  angled: boolean;
};
type Hit = Trace | null | undefined;
type Edges = { l?: Hit; r?: Hit };
const key = (x: number, z: number) => Math.floor(x) * 65536 + Math.floor(z);

type Section = Pick<
  Station,
  | "x"
  | "z"
  | "nx"
  | "nz"
  | "link"
  | "span"
  | "bits"
  | "width"
  | "sideL"
  | "sideR"
>;
function cuts(s: Section, lines?: SideSegment[], flares = false): Edges {
  const out: Edges = {};
  if (
    !lines ||
    !!s.span ||
    !s.link ||
    s.link.kind < 5 ||
    s.link.kind > 9 ||
    s.bits & (NO_WALK | UNPAVED) ||
    s.width < 3.6
  )
    return out;
  const bridge = !!(s.bits & BRIDGE);
  const slab = s.link.detail?.layer || 0;
  for (const e of lines) {
    const layer = ((e.code >> 4) & 15) - 5;
    if (
      !!(e.code & 8) !== bridge ||
      (layer !== slab && (!bridge || (layer && slab)))
    )
      continue;
    const along = e.v * s.nx - e.u * s.nz;
    const norm = e.u * e.u + e.v * e.v;
    const angled = along * along < 0.91 * norm;
    if (!norm || (angled && (!flares || along * along < 0.76 * norm))) continue;
    const x = e.x - s.x,
      z = e.z - s.z;
    const t = (x * s.nz - z * s.nx) / along;
    if (t < 0 || t > 1) continue;
    const offset = ((x + t * e.u) * s.nx + (z + t * e.v) * s.nz) * 69;
    const side = offset > 0 ? "l" : "r",
      known = offset > 0 ? s.sideL : s.sideR;
    if (known === 1 || known === 4) continue;
    const distance = Math.abs(offset),
      d = distance - s.width * 0.5;
    // A negative distance would put the path *inside* the roadway.
    // Do not extend across a service lane, a plaza or a wide buffer.
    // A parallel piece may just leave the ribbon. Keep it as continuity
    // evidence only. No walk target or paving can be set outside the band.
    if (
      distance > 9.2 ||
      d < 0.28 ||
      (flares ? d > 5.58 : distance <= 8.04 && d > 5.1)
    )
      continue;
    const old = out[side];
    if (old === null || (old && Math.abs(old.distance - distance) > 0.42)) {
      out[side] = null;
      continue;
    }
    if (!old || old.distance > distance)
      out[side] = {
        distance,
        code: e.code,
        line: e,
        angled,
        back: Math.abs(along) * 69 * (along < 0 ? 1 - t : t),
        ahead: Math.abs(along) * 69 * (along < 0 ? t : 1 - t),
      };
  }
  return out;
}

// Require a stable run, not a single point crossing the path of travel.
// Quantization of 1/256 scene unit and simplification can each contribute
// a couple of decimetres of lateral jitter.
function supported(
  samples: Station[],
  all: Edges[],
  i: number,
  side: "l" | "r",
) {
  const value = all[i][side];
  if (!value || value.distance > 8.04) return;
  const wide = value.distance - samples[i].width * 0.5 > 2.95;
  const radius = wide ? 6 : 3;
  const s = samples[i],
    near: number[] = [];
  for (
    let j = Math.max(0, i - radius);
    j <= Math.min(all.length - 1, i + radius);
    j++
  ) {
    const a = all[j][side],
      b = samples[j];
    if (
      a &&
      Math.abs(a.distance - value.distance) < 0.63 &&
      s.nx * b.nx + s.nz * b.nz > 0.94 &&
      !((s.bits ^ b.bits) & BRIDGE)
    )
      near.push(a.distance);
  }
  if (near.length < (wide ? 7 : 4)) return;
  near.sort((a, b) => a - b);
  const distance = near[Math.floor(near.length / 2)];
  return distance <= 8.04 ? { ...value, distance } : value;
}

// The filtered list is immutable for one road update. Use the same
// section query for the driven street and its side roads.
const cached = new WeakMap<
  SideSegment[],
  (s: Section, flares?: boolean) => Edges
>();
export function sideSections(edges: SideSegment[]) {
  const saved = cached.get(edges);
  if (saved) return saved;
  const map = new Map<number, SideSegment[]>();
  const padding = 9.25 / 69;
  for (const e of edges) {
    const x = e.x + Math.min(0, e.u) - padding,
      z = e.z + Math.min(0, e.v) - padding;
    for (let i = Math.floor(x); i <= x + Math.abs(e.u) + 2 * padding; i++)
      for (let j = Math.floor(z); j <= z + Math.abs(e.v) + 2 * padding; j++) {
        const k = key(i, j);
        let v = map.get(k);
        if (!v) map.set(k, (v = []));
        v.push(e);
      }
  }
  const read = (s: Section, flares?: boolean) =>
    cuts(s, map.get(key(s.x, s.z)), flares);
  cached.set(edges, read);
  return read;
}
export function fitSides(
  samples: Station[],
  edges: SideSegment[],
  origin: Uint8Array,
  sources: Uint8Array,
  graph: Graph,
) {
  const ambiguous = new Uint8Array(samples.length),
    clipped = ambiguous.slice();
  const read = sideSections(edges);
  const all = samples.map((s) => read(s));
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (s.span) continue;
    let parallel: ReturnType<Graph["parallels"]> | undefined;
    for (const side of ["l", "r"] as const) {
      const bit = side === "l" ? 2 : 1;
      const axis = all[i][side];
      if (axis === null) ambiguous[i] |= bit;
      if (axis && axis.distance > 8.04) clipped[i] |= bit;
      const hit = supported(samples, all, i, side);
      if (!hit) continue;
      const left = side === "l",
        lip = left ? "vergeL" : "vergeR";
      // A service road or the opposite carriageway can own a perfectly
      // parallel footway. Do not extend across it to reach that footway.
      parallel ??= graph.parallels(s, s.nx, s.nz, 9);
      let blocked = false;
      for (const [e, d] of parallel) {
        if (
          e === s.link ||
          (s.bits ^ e.bits) & BRIDGE ||
          e.kind > 10 ||
          (e.detail?.layer ?? 0) !== (s.link?.detail?.layer ?? 0)
        )
          continue;
        const sep = left ? d : -d;
        if (sep > 1.15 && sep < hit.distance + 0.45) {
          blocked = true;
          break;
        }
      }
      if (blocked) {
        ambiguous[i] |= left ? 2 : 1;
        continue;
      }
      const gap = hit.distance - s.width * 0.5;
      // Most widths are missing. Only the path axis is observed. Estimate
      // its outer half inside the drawing limit, respecting PLATEAU edges.
      const measured = hit.code >> 8;
      const outer = measured
        ? measured / 20
        : Math.max(0.63, Math.min(1.16, gap * 0.65 + 0.53));
      const extent = Math.min(8.31 - s.width * 0.5, gap + outer);
      if (sources[s.index] & AREA) {
        if (s[lip] < gap - 0.24) continue;
      } else s[lip] = extent;
      s[left ? "sideL" : "sideR"] = 2;
      const pave = left ? "paveL" : "paveR";
      s[pave] = (hit.code & 7) > 2 ? hit.code & 7 : Math.max(2, s[pave]);
      s[left ? "walkL" : "walkR"] = hit.distance;
      if (s.index === 0 || s.index === origin.length - 1) {
        s[left ? "beyondL" : "beyondR"] = s.index === 0 ? hit.back : hit.ahead;
      }
      origin[s.index] |= left ? 2 : 1;
    }
    if (s.bits & BRIDGE && origin[s.index]) {
      // With a separately mapped sidewalk on one side, leave a shoulder
      // on the other when its use is unknown. Do not infer a prohibition.
      if (!s.sideL) {
        s.vergeL = 0.71;
        s.paveL = 0;
      }
      if (!s.sideR) {
        s.vergeR = 0.71;
        s.paveR = 0;
      }
    }
  }
  return { ambiguous, clipped };
}
