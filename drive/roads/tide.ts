import { MathUtils } from "three";

export type CoastEdge = {
  x: number;
  z: number;
  u: number;
  v: number;
  len: number;
  startSide?: number;
  endSide?: number;
  before?: CoastEdge;
  after?: CoastEdge;
  frontage?: boolean;
  peak?: number;
};
type Edge = CoastEdge;
type Vertex = { incoming?: Edge; outgoing?: Edge; ambiguous?: boolean };
// Adjacent 1/32-unit coast fragments meet exactly, including across
// page boundaries. At a corner the entire outer wedge projects onto
// one point. Select its side by the signed turn, never iteration order.
export function orientShore(edges: Map<number, Edge[]>) {
  const vertices = new Map<number, Vertex>();
  function vertex(x: number, z: number) {
    const id = x * 32 * 2097152 + z * 32;
    let v = vertices.get(id);
    if (!v) vertices.set(id, (v = {}));
    return v;
  }
  for (const list of edges.values())
    for (const e of list) {
      const a = vertex(e.x, e.z),
        b = vertex(e.x + e.u, e.z + e.v);
      if (a.outgoing) a.ambiguous = true;
      if (b.incoming) b.ambiguous = true;
      a.outgoing = b.incoming = e;
    }
  for (const { incoming: a, outgoing: b, ambiguous } of vertices.values()) {
    if (ambiguous || !a || !b) continue;
    a.after = b;
    b.before = a;
    const turn = a.v * b.u - a.u * b.v;
    if (turn) a.endSide = b.startSide = turn;
  }
}
export function shoreSide(e: Edge, a: number, b: number) {
  const along = a * e.u + b * e.v;
  if (along <= 0 && e.startSide !== undefined) return e.startSide;
  if (along >= e.len && e.endSide !== undefined) return e.endSide;
  return e.u * b - e.v * a;
}
const { clamp, smoothstep } = MathUtils;
const cell = (x: number, z: number) => Math.floor(x) * 65536 + Math.floor(z);
const radius = 3.96;
// The split at the edge of the sea and the neighbouring slope meet at
// the same place, about half the precision of a source shore segment.
export const shoreToe = 0.94;
export const bankDepth = 10;
function distance(x: number, z: number, e: Edge) {
  const a = x - e.x,
    b = z - e.z;
  const u = clamp((a * e.u + b * e.v) / e.len, 0, 1);
  return (u * e.u - a) ** 2 + (u * e.v - b) ** 2;
}

// A fading road strip alone would bring back the original heights in
// the water. Use a signed distance to the nearest directed OSM fragment
// offshore, even beyond the road cut. This also notices inlets and
// opposing shores. Only look within a few cells of a coastal road.
export function tide(edges: Map<number, Edge[]>, guide: Set<number>) {
  const ocean = new Set<number>();
  for (const id of guide)
    for (let i = -4; i <= 4; i++)
      for (let j = -4; j <= 4; j++) ocean.add(id + 65536 * i + j);

  // A vertex in a half-cell can differ in distance from its centre by
  // <= sqrt(2)/4. Discard all edges further than twice that from the
  // centre's minimum. Keep the result as long as the route lives.
  const groups = new Map<number, Edge[]>();
  function list(x: number, z: number) {
    const i = Math.floor(x * 2),
      j = Math.floor(z * 2);
    const id = i * 65536 + j;
    let out = groups.get(id);
    if (out) return out;
    const a = (i + 0.5) * 0.5,
      b = (j + 0.5) * 0.5;
    const all: Edge[] = [];
    let min = radius * radius;
    const base = cell(a, b);
    for (let k = -5; k <= 5; k++)
      for (let n = -5; n <= 5; n++) {
        const rows = edges.get(base + 65536 * k + n);
        if (!rows) continue;
        for (const e of rows) {
          const d = distance(a, b, e);
          if (d > (radius + 0.36) ** 2) continue;
          all.push(e);
          min = Math.min(min, d);
        }
      }
    const limit = (Math.sqrt(min) + 0.709) ** 2;
    out = all.filter((e) => distance(a, b, e) <= limit);
    groups.set(id, out);
    return out;
  }
  function read(
    x: number,
    z: number,
    slope: boolean,
    raw = 0,
    save?: Float64Array,
    index = 0,
  ) {
    if (!ocean.has(cell(x, z))) return slope ? 0 : -Infinity;
    let nearest: Edge | undefined;
    let shortest = radius * radius;
    for (const e of list(x, z)) {
      const d = distance(x, z, e);
      if (d >= shortest) continue;
      shortest = d;
      nearest = e;
    }
    if (!nearest) {
      if (save) save[index] = 0;
      return slope ? 0 : -Infinity;
    }
    const side = shoreSide(nearest, x - nearest.x, z - nearest.z);
    const d = Math.sqrt(shortest) * (side > 0 ? 69 : -69);
    if (!slope) return d;
    // A separately measured low rock can inherit the height of a
    // nearby hill from the coarse terrain. Preserve its DEM ceiling.
    // A zero sample is not land.
    if (nearest.peak !== undefined && raw > 0 && d <= 0) {
      const limit =
        nearest.peak *
        smoothstep(-d, 2.5, Math.min(25, Math.max(9, nearest.peak * 0.68)));
      return Math.max(0, 1 - limit / raw);
    }
    const beach = nearest.frontage || nearest.peak !== undefined;
    // Negative values are a separate dry-bank taper. The public water
    // amount must stay zero on dry land, including the opposite bank.
    if (!beach && d <= 0 && d > -bankDepth) {
      const profile = -smoothstep(d, -bankDepth, -shoreToe);
      if (save) save[index] = profile;
      return profile;
    }
    // The shader starts colouring the water at the unrounded shoreline.
    // Its first interpolated pixel can see landward vertices one grid
    // diagonal away, in addition to the 1/32-unit shore quantisation.
    // Finish the descent on land before that pixel. Claims preserve
    // roads, walls and utilities on both sides of the mapped waterline.
    // The waterline splits the last diagonal at the mapped bank.
    // Fading the wet vertex itself would lift a spike almost to the
    // full height of the cliff.
    const amount =
      (beach ? smoothstep(d, -11, -5.2) : Number(d > 0)) *
      (1 - smoothstep(d, 190, 266));
    if (save) save[index] = amount;
    return amount;
  }

  // The finest street grid moves by 2 units but retains 6 of its 8
  // rows of cells on a straight drive. Reuse only this exact lattice,
  // never an arbitrary verge/vegetation query. A toroidal buffer keeps
  // at most 64 x 400 doubles. Reef ceilings above depend on the input
  // height and intentionally never enter it.
  const recent: { id: number; values: Float64Array }[] = [];
  function gridProfile(x: number, z: number, raw: number) {
    const u = Math.round(x * 20),
      v = Math.round(z * 20);
    if (
      Math.abs(x * 20 - u) > 1e-8 ||
      Math.abs(z * 20 - v) > 1e-8 ||
      !(raw > 0)
    )
      return read(x, z, true, raw);
    const i = Math.floor(u / 20),
      j = Math.floor(v / 20);
    const id = i * 65536 + j,
      slot = (i & 7) * 8 + (j & 7);
    let cache = recent[slot];
    if (!cache || cache.id !== id) {
      const values = cache?.values ?? new Float64Array(400);
      values.fill(NaN);
      recent[slot] = cache = { id, values };
    }
    const k = (u - i * 20) * 20 + v - j * 20;
    const t = cache.values[k];
    return Number.isNaN(t) ? read(x, z, true, raw, cache.values, k) : t;
  }
  return {
    edges,
    gridProfile,
    profile: (x: number, z: number, raw?: number) => read(x, z, true, raw),
    gridAmount: (x: number, z: number, raw: number) =>
      Math.max(0, gridProfile(x, z, raw)),
    amount: (x: number, z: number, raw?: number) =>
      Math.max(0, read(x, z, true, raw)),
    ocean,
    signed: (x: number, z: number) => read(x, z, false),
  };
}
