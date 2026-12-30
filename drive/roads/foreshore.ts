import { MathUtils, type BufferGeometry } from "three";
import { distanceSquared, type Graph, type Node } from "./network.ts";
import {
  bankDepth,
  tide,
  orientShore,
  shoreSide,
  type CoastEdge,
} from "./tide.ts";
import type { ShoreSupport } from "./shore-fill.ts";
import anchors from "./shore-fixtures.json" with { type: "json" };
import { shoreCells } from "./offshore.ts";
import { earthworkFor } from "./earthwork-field.ts";
import { BRIDGE } from "../street-profile.ts";
const { clamp, lerp, smoothstep } = MathUtils;
// Keep the original datum across the full 3.45 m cell diagonal.
const dryGuard = 4.95;
export const shoreAllowance = 1.85;
type Deck = (t: number) => number;
type Edge = CoastEdge;
type Station = {
  x: number;
  z: number;
  t: number;
  reach: number;
  flat: number;
  nx: number;
  nz: number;
};
type Guide = Edge & { a: Station; b: Station };
type CellMap<T> = Map<number, T[]>;
type Formation = Edge & { y: number; gradient: number; width: number };
type Coast = {
  formation?: CellMap<Formation>;
  support?: ShoreSupport;
  natural: boolean;
  grid: CellMap<Guide>;
  tide: ReturnType<typeof tide>;
  under: Uint8Array;
  tags: Uint16Array;
  claims?: (
    x: number,
    z: number,
    roadDistance: number,
    ground?: number,
    target?: number,
    natural?: boolean,
  ) => number;
  dirty?: boolean;
  joints?: WeakSet<Node>;
};
const byRoad = new WeakMap<Deck, Coast>();
const cell = (x: number, z: number) => Math.floor(x) * 65536 + Math.floor(z);
function insert<T>(map: CellMap<T>, id: number, part: T) {
  const group = map.get(id);
  if (group) group.push(part);
  else map.set(id, [part]);
}

// All coordinates are in scene units. Keep the source direction: in
// projected tile coordinates north is -Z and water has a positive cross.
export function shoreEdges(
  rows: Map<string, { coast: number[]; reefs?: Map<number, number> }>,
) {
  const edges: CellMap<Edge> = new Map();
  for (const { coast, reefs } of rows.values())
    for (let j = 0; j < coast.length; j += 4) {
      const x = coast[j],
        z = coast[j + 1],
        u = coast[j + 2],
        v = coast[j + 3];
      insert(edges, cell(x + u * 0.5, z + v * 0.5), {
        x,
        z,
        u,
        v,
        len: u * u + v * v,
        peak: reefs?.get(j / 4),
        before: undefined,
        after: undefined,
        startSide: undefined,
        endSide: undefined,
        frontage: false,
      });
    }
  orientShore(edges);
  return edges;
}
function bank(edges: CellMap<Edge>, x: number, z: number, t: number): Station {
  let hit: Edge | undefined;
  let nearest = 1.42 ** 2,
    nx = 0,
    nz = 0,
    land = false;
  const id = cell(x, z);
  for (let i = -2; i <= 2; i++)
    for (let j = -2; j <= 2; j++) {
      const list = edges.get(id + 65536 * i + j);
      if (!list) continue;
      for (const e of list) {
        const a = x - e.x,
          b = z - e.z;
        const f = clamp((a * e.u + b * e.v) / e.len, 0, 1);
        const dx = f * e.u - a,
          dz = f * e.v - b;
        const d = dx * dx + dz * dz;
        if (d >= nearest) continue;
        nearest = d;
        nx = dx;
        nz = dz;
        hit = e;
        land = shoreSide(e, a, b) < 0;
      }
    }
  if (hit && land) {
    hit.frontage = true;
    // Follow the same directed bank around short coves. Do not jump
    // a channel to a parallel embankment just because it is nearby.
    for (const key of ["before", "after"] as const) {
      let distance = 0;
      for (
        let e: Edge | undefined = hit[key];
        e && e !== hit && distance < 0.62;
        e = e[key]
      ) {
        e.frontage = true;
        distance += Math.sqrt(e.len);
      }
    }
  }
  const r = Math.sqrt(nearest);
  return {
    x,
    z,
    t,
    reach: land ? r : 0,
    flat: 0,
    nx: r ? nx / r : 0,
    nz: r ? nz / r : 0,
  };
}

// Precompute small, world-anchored sections once per trip. An excursion
// into a different neighbourhood must not rotate the cut or move the sea.
export function registerShore(
  g: BufferGeometry,
  length: number,
  rows: Map<string, { coast: number[]; reefs?: Map<number, number> }>,
  height?: (x: number, z: number) => number,
) {
  const edges = shoreEdges(rows);
  if (!edges.size) return;
  shoreCells(g.userData.deck, edges);
  const p = g.attributes.position,
    last = p.count / 2 - 1;
  const stride = Math.max(1, Math.round((7.5 * last) / length));
  const grid: CellMap<Guide> = new Map();
  const hold = new Float32Array(last + 1);
  let a: Station | undefined;
  for (let i = 0; ; i = Math.min(last, i + stride)) {
    const k = 2 * i;
    const b = bank(
      edges,
      (p.getX(k) + p.getX(k + 1)) * 0.5,
      (p.getZ(k) + p.getZ(k + 1)) * 0.5,
      i / last,
    );
    if (height && b.reach) {
      // Preserve a low-gradient foreshore as a single platform. Cutting
      // the road below a level quay would make an artificial sea wall
      // and leave its trees, adjacent lots and pavement on different levels.
      const cross =
        Math.abs(
          height(b.x, b.z) -
            height(b.x + (b.nx * 20) / 69, b.z + (b.nz * 20) / 69),
        ) * 69;
      const reach = Math.ceil((24 * last) / length);
      const lo = Math.max(0, i - reach),
        hi = Math.min(last, i + reach);
      const along =
        (Math.abs(p.getY(2 * hi) - p.getY(2 * lo)) * 69 * last) /
        ((hi - lo) * length);
      b.flat =
        (1 - smoothstep(along, 0.013, 0.043)) *
        (1 - smoothstep(cross, 0.65, 2.34)) *
        (1 - smoothstep(b.reach * 69, 66, 91));
    }
    if (a) {
      const first = Math.round(a.t * last);
      for (let j = first; j <= i; j++)
        hold[j] = lerp(a.flat, b.flat, (j - first) / (i - first));
    }
    if (a && a.reach > 0 && b.reach > 0) {
      const u = b.x - a.x,
        v = b.z - a.z,
        len = u * u + v * v;
      if (len > 1e-10) {
        const part = { x: a.x, z: a.z, u, v, len, a, b };
        // Index only the nearby strip. At most a few hundred metres
        // of shore need visiting even on an inter-city trip.
        const d = 1.75;
        for (let x = Math.floor(a.x - d); x <= Math.floor(a.x + d); x++)
          for (let z = Math.floor(a.z - d); z <= Math.floor(a.z + d); z++)
            insert(grid, cell(x, z), part);
      }
    }
    if (i === last) break;
    a = b;
  }
  if (!grid.size) return;
  const { deck, under, tags } = g.userData;
  byRoad.set(deck, {
    grid,
    natural: !height || !earthworkFor(height),
    under,
    tags,
    tide: tide(edges, new Set(grid.keys())),
  });
  return hold;
}

// Use the actual walls the renderer exports. Treat pylons as points,
// not the span of a wire. Preserve a terrain cell on each side of a
// street: terrain vertices may be 3.45 m apart even at street level.
export function protectShore(
  deck: Deck,
  graph: Graph,
  walls: number[][],
  utilities?: number[][][],
) {
  const c = byRoad.get(deck);
  if (!c) return;
  c.support = undefined;
  const grid = c.tide.ocean;
  const guard: CellMap<Edge & { root: boolean }> = new Map();
  function add(x: number, z: number, u = 0, v = 0, root = false) {
    const lowX = Math.floor(x + Math.min(u, 0) - 0.14),
      highX = Math.floor(x + Math.max(u, 0) + 0.14);
    const lowZ = Math.floor(z + Math.min(v, 0) - 0.14),
      highZ = Math.floor(z + Math.max(v, 0) + 0.14);
    const e = { x, z, u, v, len: u * u + v * v || 1, root };
    for (let a = lowX; a <= highX; a++)
      for (let b = lowZ; b <= highZ; b++) {
        const id = cell(a, b);
        if (grid.has(id)) insert(guard, id, e);
      }
  }
  for (const row of walls)
    for (let j = 0; j < row.length; j += 4)
      add(row[j], row[j + 1], row[j + 2] - row[j], row[j + 3] - row[j + 1]);
  if (utilities) {
    for (const [x, z] of utilities[0]) add(x, z);
    for (const [x, z, u, v] of utilities[1]) {
      add(x, z);
      add(u, v);
    }
  }
  // Keep mapped roots and furniture on the far bank at their original
  // datum, even in hosts that cannot sample the split coastline mesh.
  if (c.natural)
    for (const [x, z, u = 0, v = 0] of anchors)
      add(x / 690, z / 690, u / 690, v / 690, true);
  c.dirty = true;
  c.joints = undefined;
  c.claims = (x, z, d, h, cap, natural = false) => {
    let limit = 9;
    let tide: number | undefined;
    const list = guard.get(cell(x, z));
    if (list)
      for (const e of list) {
        if (e.root && !natural) continue;
        const a = x - e.x,
          b = z - e.z;
        const t = clamp((a * e.u + b * e.v) / e.len, 0, 1);
        const gap = Math.hypot(a - t * e.u, b - t * e.v) * 69;
        // Across a real water boundary the last shared ground edge is
        // split at the toe. The broad land buffer need not push a wet
        // vertex up to a building on the opposite bank. Keep full
        // support for utilities, walls touching water and uncertain ends.
        if (
          !natural &&
          h === undefined &&
          gap < 8.7 &&
          gap > 2.25 &&
          (e.u !== 0 || e.v !== 0) &&
          (tide ??= c.tide.signed(x, z)) > 0
        ) {
          const shore = c.tide.signed(e.x + t * e.u, e.z + t * e.v);
          if (Number.isFinite(shore) && shore < -2.25) continue;
        }
        limit = Math.min(limit, gap);
        if (limit <= 3.8) return 0;
      }
    const fixed = smoothstep(limit, natural ? dryGuard : 3.8, 8.7);
    limit = 9;
    let elevated = false;
    graph.nearLane(x, z, 9, (e) => {
      const distance = Math.sqrt(distanceSquared(x, z, e));
      // The road that initiated the cut is already held at its own
      // formation height. Only a closer, different line needs protection.
      if (distance < d - 2.45) {
        // The interior of an explicitly raised bridge is not ground.
        // Keep both landings (including uncertain short links), ordinary
        // elevated roads and the inland side of a coastal crossing.
        if (h === undefined && e.bits & BRIDGE && (e.detail?.layer ?? 0) > 0) {
          const m = 69 * ((x - e.a.x) * e.dx + (z - e.a.z) * e.dz);
          // A measured bridge is one structure across consecutive source
          // ways. Protect the two actual abutments in engineering metres,
          // not each interior node where the centreline changes direction.
          const b = e.structure;
          // A dry slope also leaves a whole grid diagonal behind the
          // landing. Apply the same clearance on both sides of a joint.
          const landing = natural ? 9.5 : 4.5;
          if (b && (natural || (tide ??= c.tide.signed(x, z)) > 0)) {
            const at = lerp(b.start, b.end, clamp(m / e.metres, 0, 1));
            const end = b.span.line[b.span.line.length - 1][2];
            const seats = b.span.bearings;
            if (
              Math.min(at - (seats?.[0] ?? 0), (seats?.[1] ?? end) - at) >
              landing
            )
              return false;
          }
          if (
            !(b && (natural || b.span.bearings)) &&
            (m > landing || c.joints?.has(e.a)) &&
            (e.metres - m > landing || c.joints?.has(e.b)) &&
            (natural || (tide ??= c.tide.signed(x, z)) >= -shoreAllowance)
          )
            return false;
        }
        const margin = distance - e.width * 0.5;
        if (
          h === undefined &&
          !natural &&
          margin >= -0.35 &&
          margin < 2.2 &&
          c.support &&
          !(e.bits & BRIDGE) &&
          !e.detail?.layer &&
          !e.fill &&
          !e.structure &&
          (tide ??= c.tide.signed(x, z)) > 0.1 &&
          c.support(e, x, z, margin)
        )
          return false;
        limit = Math.min(limit, margin);
        elevated ||= !!(e.bits & BRIDGE) || !!e.detail?.layer;
      }
      return limit <= (elevated ? 3.8 : 1.5) && (elevated || h === undefined);
    });
    if (natural) return Math.min(fixed, smoothstep(limit, dryGuard, 8.7));
    // Leave room for the water between a narrow verge and the shore.
    // The active pavement has a separate sloping toe at these cuts.
    let weight =
      h === undefined && !elevated
        ? smoothstep(limit, 2.7, 4.15)
        : smoothstep(limit, 3.8, 8.7);
    // Only narrow the buffer at the actual waterline. A blanket
    // reduction can put a long pocket of air under a parallel lane.
    // Shore returns and the active toe meet the last dry terrain cell.
    if (h === undefined && weight < 1 && limit > (elevated ? 3.8 : 1.5)) {
      const shore = tide ?? c.tide.signed(x, z);
      const release = elevated
        ? smoothstep(limit, 3.8, 4.6)
        : smoothstep(limit, 1.5, 2.2);
      weight +=
        (release - weight) *
        (elevated
          ? smoothstep(shore, -4.1, -1.6)
          : smoothstep(shore, -2.5, -1.15));
    }
    if (
      !elevated &&
      weight < 1 &&
      h !== undefined &&
      cap !== undefined &&
      h > cap
    ) {
      // Where a side street itself was lowered, supporting it at
      // the original terrain height would leave a tall ridge just
      // behind the shoulder. Use only the finished cut, never raw OSM
      // elevations or the nearest road on a different level.
      const lines = c.formation?.get(cell(x, z));
      if (lines) {
        let floor = -Infinity;
        for (const e of lines) {
          const a = x - e.x,
            b = z - e.z;
          const t = clamp((a * e.u + b * e.v) / e.len, 0, 1);
          const margin =
            Math.hypot(a - e.u * t, b - e.v * t) * 69 - e.width * 0.5;
          if (margin > limit + 1.1) continue;
          floor = Math.max(
            floor,
            e.y + t * e.gradient - (0.14 + 0.048 * Math.max(0, margin)) / 69,
          );
        }
        if (Number.isFinite(floor))
          weight = Math.max(weight, clamp((h - floor) / (h - cap), 0, 1));
      }
    }
    return Math.min(weight, fixed);
  };
}
// The next terrain recut shares the verified internal nodes of the
// finished deck. Never remove the footing at either real landing.
export function openChannelJoints(deck: Deck, joints: Node[]) {
  const c = byRoad.get(deck);
  if (c) c.joints = new WeakSet(joints);
}
export function shoreTide(deck: Deck) {
  return byRoad.get(deck)?.tide;
}
export function setShoreSupport(deck: Deck, test: ShoreSupport) {
  const c = byRoad.get(deck);
  if (c) c.support = test;
}
export function shoreDistance(deck: Deck) {
  return byRoad.get(deck)?.tide.signed;
}
export function coastChanged(deck: Deck, paths: number[][]) {
  const c = byRoad.get(deck);
  if (!c?.dirty) return false;
  const lines = paths[4],
    grid: CellMap<Formation> = new Map();
  if (lines)
    for (let j = 4; j < lines.length; j += 4) {
      const width = lines[j + 3];
      if (!width) continue;
      const x = lines[j - 4],
        z = lines[j - 3],
        y = lines[j - 2],
        u = lines[j] - x,
        v = lines[j + 1] - z;
      const e = {
        x,
        z,
        u,
        v,
        len: u * u + v * v || 1,
        y,
        gradient: lines[j + 2] - y,
        width,
      };
      const r = (width * 0.5 + 10) / 69;
      for (
        let a = Math.floor(x + Math.min(u, 0) - r);
        a <= x + Math.max(u, 0) + r;
        a++
      )
        for (
          let b = Math.floor(z + Math.min(v, 0) - r);
          b <= z + Math.max(v, 0) + r;
          b++
        )
          if (c.grid.has(cell(a, b))) insert(grid, cell(a, b), e);
    }
  c.formation = grid;
  c.dirty = false;
  return true;
}

type Cut = {
  x: number;
  z: number;
  d: number;
  t: number;
  drop: number;
  exposure: number;
  mix: number;
};
function section(list: Guide[], x: number, z: number): Cut | undefined {
  let best = 1.6 * 1.6,
    at = 0,
    edge: Guide | undefined;
  for (const e of list) {
    const u = x - e.x,
      v = z - e.z;
    const f = clamp((u * e.u + v * e.v) / e.len, 0, 1);
    const d = (u - f * e.u) ** 2 + (v - f * e.v) ** 2;
    if (d >= best) continue;
    edge = e;
    best = d;
    at = f;
  }
  if (!edge || best < 0.13 ** 2) return;
  const { a, b } = edge;
  const d = Math.sqrt(best) * 69;
  const nx = lerp(a.nx, b.nx, at),
    nz = lerp(a.nz, b.nz, at);
  const along =
    69 * ((x - edge.x - at * edge.u) * nx + (z - edge.z - at * edge.v) * nz);
  if (along <= 0) return;
  const r = lerp(a.reach, b.reach, at) * 69;
  const t = lerp(a.t, b.t, at);
  const exposure =
    smoothstep(along / d, 0.08, 0.62) *
    smoothstep(d, 9, 11) *
    smoothstep(r, 6, 11) *
    (1 - smoothstep(r, 66, 92)) *
    (1 - smoothstep(d, 74, 110));
  if (exposure <= 0) return;
  // Clip the artificial ridge beyond the normal road bed. The final
  // slope meets the same ground texture, without adding a water plane.
  const mix = smoothstep(
    along,
    Math.max(10, r - Math.min(22, r * 0.53)),
    r + 2,
  );
  const flat = lerp(a.flat, b.flat, at);
  const drop = 0.16 + 0.036 * Math.max(0, d - 10) * (1 - flat);
  return { x, z, d, t, drop, mix: mix * (1 - flat), exposure };
}
function lower(c: Coast, deck: Deck, q: Cut, h: number) {
  const i = Math.round(q.t * (c.tags.length - 1));
  if (c.under[i] || c.tags[i] & BRIDGE) return h;
  const y = deck(q.t);
  const edge = Math.max(0, y - q.drop / 69);
  const cap = lerp(edge, Math.max(0, edge - 14 / 69), q.mix);
  if (h <= cap || !c.claims) return h;
  return lerp(h, cap, q.exposure * c.claims(q.x, q.z, q.d, h, cap));
}

export function shoreTrim(
  deck: Deck,
  xs: number[],
  zs: number[],
  left: number,
  top: number,
  raised?: Float32Array,
) {
  let built: Coast | undefined;
  const points: (Cut & { index: number })[] = [];
  const water: number[] = [];
  let guard: Coast["claims"];
  const weights: number[] = [];
  return (
    positions: {
      getY: (i: number) => number;
      setY: (i: number, y: number) => unknown;
    },
    changed: number[],
  ) => {
    const c = byRoad.get(deck);
    if (!c) return;
    if (built !== c) {
      built = c;
      points.length = 0;
      water.length = 0;
      guard = undefined;
      // Group adjacent X samples in the same map cell. Only visit
      // the part of each row close to the coast.
      const end = xs
        .map((x, i) => (i && Math.floor(x) === Math.floor(xs[i - 1]) ? 0 : i))
        .filter((i) => i);
      end.push(xs.length);
      for (let j = 0; j < zs.length; j++) {
        const z = top + zs[j];
        let i = 0;
        for (const last of end) {
          const id = cell(left + xs[i], z);
          if (!c.tide.ocean.has(id)) {
            i = last;
            continue;
          }
          const list = c.grid.get(id);
          const amount =
            last - i === 20 && zs[j + 1] - zs[j] < 0.06
              ? c.tide.gridProfile
              : c.tide.profile;
          for (; i < last; i++) {
            const x = left + xs[i];
            const index = j * xs.length + i;
            if (positions.getY(index) <= 0) continue;
            // The shared field already tapers to water. Cutting these
            // points again would put the land below its roadside props.
            if (raised && raised[index] > 0.025 / 69) continue;
            const wet = amount(x, z, 69 * positions.getY(index));
            if (wet > 0 || (wet < 0 && c.natural)) water.push(x, z, index, wet);
            if (!list || wet >= 1) continue;
            const cut = section(list, x, z);
            if (cut) points.push({ ...cut, index });
          }
        }
      }
    }
    for (const q of points) {
      const k = q.index,
        h = positions.getY(k);
      const y = lower(c, deck, q, h);
      if (y >= h) continue;
      changed.push(k, h);
      positions.setY(k, y);
    }
    if (!c.claims) return;
    // The wet strip depends on the current street graph, buildings and
    // utilities, never the height of the active deck. The graph callback
    // is replaced when any of these inputs changes.
    if (guard !== c.claims) {
      guard = c.claims;
      weights.length = 0;
      for (let i = 0; i < water.length; i += 4) {
        const wet = water[i + 3];
        weights.push(
          Math.abs(wet) *
            guard(
              water[i],
              water[i + 1],
              Infinity,
              undefined,
              undefined,
              wet < 0,
            ),
        );
      }
    }
    for (let i = 0; i < water.length; i += 4) {
      const k = water[i + 2],
        h = positions.getY(k);
      if (h <= 0) continue;
      const mix = weights[i / 4];
      if (mix <= 0) continue;
      changed.push(k, h);
      positions.setY(k, h * (1 - mix));
    }
  };
}

// Decorative roots use the untrimmed height field. At the back of a
// slope the last 3.45 m triangle can still fall away even though the
// analytic cut at the root is zero. Use the same world grid and diagonal
// as streetGrid, independently of the order in which tiles were loaded.
function unsupportedBank(
  c: Coast,
  deck: Deck,
  x: number,
  z: number,
  level: (x: number, z: number) => number,
) {
  const protect = c.claims;
  if (!c.natural || !protect || c.tide.signed(x, z) < -bankDepth - dryGuard)
    return false;
  const raw = level(x, z) * 69;
  if (raw <= 0.4) return false;
  const i = Math.floor(x * 20),
    j = Math.floor(z * 20);
  const u = x * 20 - i,
    v = z * 20 - j;
  let ground = 0,
    cut = 0;
  const add = (a: number, b: number, w: number) => {
    if (w <= 0) return;
    const px = (i + a) / 20,
      pz = (j + b) / 20;
    let h = level(px, pz);
    const amount = c.tide.gridProfile(px, pz, h * 69);
    const list = c.grid.get(cell(px, pz));
    const q = list && amount < 1 && section(list, px, pz);
    if (q) h = lower(c, deck, q, h);
    if (amount > 0) h *= 1 - amount * protect(px, pz, Infinity);
    if (amount < 0)
      cut -=
        w *
        69 *
        h *
        amount *
        protect(px, pz, Infinity, undefined, undefined, true);
    ground += w * h * 69;
  };
  if (u + v <= 1) {
    add(0, 0, 1 - u - v);
    add(1, 0, u);
    add(0, 1, v);
  } else {
    add(1, 1, u + v - 1);
    add(1, 0, 1 - v);
    add(0, 1, 1 - u);
  }
  // Keep roots clear when the remaining support falls away. Inside a
  // guard band a separate side-road cut can already use that tolerance.
  return (
    cut > 0.02 &&
    (raw - ground + cut > 0.38 ||
      protect(x, z, Infinity, undefined, undefined, true) < 1)
  );
}

// Keep decorative plants off the part of the slope where the original
// elevation would leave their roots hanging over the cut.
export function coastalBank(
  deck: Deck,
  x: number,
  z: number,
  h: (x: number, z: number) => number,
) {
  const c = byRoad.get(deck);
  if (!c) return false;
  const id = cell(x, z);
  if (!c.tide.ocean.has(id)) return false;
  const wet = c.tide.profile(x, z, 69 * h(x, z));
  if (
    wet > 0 &&
    c.claims &&
    h(x, z) * 69 * wet * c.claims(x, z, Infinity) > 0.4
  )
    return true;
  if (unsupportedBank(c, deck, x, z, h)) return true;
  const list = c.grid.get(id);
  if (!list) return false;
  const q = section(list, x, z);
  if (!q) return false;
  const raw = h(x, z);
  return (raw - lower(c, deck, q, raw)) * 69 > 0.4;
}
