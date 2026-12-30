import { MathUtils } from "three";

type Height = (x: number, z: number) => number;
type Point = { x: number; z: number };
type Control = Point & { y: number };
type Page = { nodes: Control[]; fixed: Control[] };
type Sample = Control & { level: number; inland: number };
type Cell = { points: Sample[]; grid?: Float64Array };
const { clamp, lerp, smoothstep } = MathUtils;
const key = (i: number, j: number) => 65536 * i + j;
const cell = (x: number, z: number) => key(Math.floor(x), Math.floor(z));
const n = 8;

function gap(x: number, z: number, a: Point, b: Point) {
  const u = b.x - a.x,
    v = b.z - a.z,
    l = u * u + v * v;
  const t = l ? clamp(((x - a.x) * u + (z - a.z) * v) / l, 0, 1) : 0;
  return (x - a.x - t * u) ** 2 + (z - a.z - t * v) ** 2;
}
const distance2 = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
const same = (a: Control, b: Control) =>
  Math.abs(a.y - b.y) <= 4 + 1e-9 && distance2(a, b) <= 4;
function around(p: Point, visit: (id: number) => void) {
  const home = cell(p.x, p.z);
  for (let i = -2; i <= 2; i++)
    for (let j = -2; j <= 2; j++) visit(home + key(i, j));
}

// The majority of the cluster must follow this route. A short spur
// in a cutting can share a few cells with the higher adjacent road.
function follows(path: Point[], group: Control[]) {
  const hits = group.filter((p) =>
    path.some((q, i) => i > 0 && gap(p.x, p.z, path[i - 1], q) < (9 / 69) ** 2),
  );
  return (
    2 * hits.length > group.length &&
    hits.some((a) => hits.some((b) => distance2(a, b) > 2.25))
  );
}

function groups(
  base: Height,
  rows: ReadonlyMap<string, Page>,
  cover: ReadonlyMap<number, number>,
  signed: Height,
  strength: Height,
  path: Point[],
) {
  const high = new Map<number, Control>();
  for (const { nodes } of rows.values())
    for (const p of nodes) {
      if (p.y < 14 || !cover.has(cell(p.x, p.z))) continue;
      const h = base(p.x, p.z) * 69,
        rise = p.y - h;
      if (h <= 1 || rise < 7 || rise > 25) continue;
      const d = -signed(p.x, p.z);
      if (d >= 30 && d <= 120 && strength(p.x, p.z) === 1)
        high.set(cell(p.x, p.z), p);
    }
  if (high.size < 5) return;
  const near = new Map<number, Cell>();
  let nodes: Map<number, Control> | undefined;
  for (const [id, seed] of high) {
    high.delete(id);
    const group = [seed];
    let lo = seed.y,
      hi = lo;
    // Flood only between adjacent, similarly high observations.
    for (const p of group) {
      lo = Math.min(lo, p.y);
      hi = Math.max(hi, p.y);
      around(p, (k) => {
        const a = high.get(k);
        if (a && same(a, p)) {
          high.delete(k);
          group.push(a);
        }
      });
    }
    if (
      group.length < 5 ||
      hi - lo > 5.5 ||
      !group.some((a) => group.some((b) => distance2(a, b) >= 9)) ||
      !follows(path, group)
    )
      continue;
    if (!nodes) {
      nodes = new Map();
      for (const page of rows.values())
        for (const p of page.nodes) nodes.set(cell(p.x, p.z), p);
    }
    // A separate lower control within 138 m can be a descending side
    // road. Leave room below the deck limit for the curve and the
    // uncertainty of each centroid. Also protect absolute h1 locks.
    const all = nodes;
    let conflict = false;
    // A straight segment through water must be at least as long as
    // the sum of the two bank distances. Check both halves, using
    // the 30 m lower bound at the measured endpoints.
    for (let i = 0; i < group.length; i++)
      for (let j = 0; j < i; j++) {
        const p = group[i],
          q = group[j];
        if (!same(p, q)) continue;
        const half = 34.5 * Math.sqrt(distance2(p, q));
        if (half >= 30 - signed((p.x + q.x) * 0.5, (p.z + q.z) * 0.5))
          conflict = true;
      }
    for (const page of rows.values())
      if (
        page.fixed.some(
          (p) => p.y === 3 && group.some((q) => distance2(p, q) < 16),
        )
      )
        conflict = true;
    for (const p of group)
      around(p, (k) => {
        const q = all.get(k);
        if (!q || p.y - q.y <= 5.5) return;
        const d = distance2(p, q);
        if (d <= 4 && p.y - q.y > 69 * 0.1 * Math.sqrt(d)) conflict = true;
      });
    if (conflict) continue;
    const median = group.map((p) => p.y).sort((a, b) => a - b)[
      Math.floor(group.length / 2)
    ];
    for (const p of group) {
      const sample = {
        ...p,
        level: (p.y + median) * 0.5,
        inland: -signed(p.x, p.z),
      };
      around(p, (k) => {
        const q = near.get(k);
        if (q) q.points.push(sample);
        else near.set(k, { points: [sample] });
      });
    }
  }
  if (nodes && near.size) return { near, nodes };
}

// A coarse pixel averaged with seawater can flatten a high headland.
// Correct the shared field, never the main ribbon in isolation. The
// first 24 m stay fixed at the knots (diagonal 12.20 m). This also
// leaves the shore toe clear of a 3.45 m ground triangle.
export function coastShelf(
  base: Height,
  height: Height,
  rows: ReadonlyMap<string, Page>,
  cover: ReadonlyMap<number, number>,
  signed: Height,
  strength: Height,
  path: Point[],
) {
  const field = groups(base, rows, cover, signed, strength, path);
  if (!field) return;
  const { near, nodes } = field;
  const band = (i: number) => cover.get(i) ?? 0;
  function rise(x: number, z: number, group: Sample[]) {
    const inland = -signed(x, z);
    if (!Number.isFinite(inland) || inland <= 24) return 0;
    let weight = 0,
      dry = 0,
      sum = 0,
      best = 4;
    for (const p of group) {
      const d = (x - p.x) ** 2 + (z - p.z) ** 2;
      if (d >= 4) continue;
      // Verify a dry connection to the candidate knot too. Fade the
      // last 12 m of certainty instead of introducing a hard rim.
      const link = smoothstep(inland + p.inland - 69 * Math.sqrt(d), 0, 12);
      if (!link) continue;
      dry = Math.max(dry, link);
      const w = link * (1 - d / 4) ** 2;
      weight += w;
      sum += w * p.level;
      best = Math.min(best, d);
    }
    if (!weight) return 0;
    // Compact support around the measured chain, including gaps
    // between consecutive centres. Do not extend it across an inlet.
    for (let a = 0; a < group.length; a++)
      for (let b = 0; b < a; b++) {
        if (same(group[a], group[b]))
          best = Math.min(best, gap(x, z, group[a], group[b]));
      }
    const top = sum / weight,
      k = cell(x, z);
    let guard = 1;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const p = nodes.get(k + key(i, j));
        if (p && p.y < top - 6)
          guard = Math.min(guard, (p.x - x) ** 2 + (p.z - z) ** 2);
      }
    const h = height(x, z) * 69,
      u = x - Math.floor(x),
      v = z - Math.floor(z);
    const taper = lerp(
      lerp(band(k), band(k + 65536), u),
      lerp(band(k + 1), band(k + 65537), u),
      v,
    );
    const rate =
      dry *
      taper *
      strength(x, z) *
      smoothstep(inland, 24, 38) *
      smoothstep(h, 1, 3) *
      (1 - smoothstep(Math.sqrt(best) * 69, 26, 96)) *
      smoothstep(guard, 0.06, 0.95);
    return (clamp(top - h, 0, 25) * rate) / 69;
  }
  // Cache just the cells in use. Both incident faces ask the same
  // neighbours for their common boundary, even if grids load in reverse.
  function grid(left: number, top: number) {
    const values = new Float64Array((n + 1) ** 2);
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const x = left + i / n,
          z = top + j / n,
          q = near.get(cell(x, z));
        if (q) values[j * (n + 1) + i] = rise(x, z, q.points);
      }
    return values;
  }
  return (x: number, z: number) => {
    const h = height(x, z);
    if (h <= 0) return h;
    const a = Math.floor(x),
      b = Math.floor(z),
      q = near.get(key(a, b));
    if (!q) return h;
    const values = (q.grid ??= grid(a, b));
    const u = (x - a) * n,
      v = (z - b) * n,
      i = Math.floor(u),
      j = Math.floor(v),
      k = i + j * (n + 1);
    return (
      h +
      lerp(
        lerp(values[k], values[k + 1], u - i),
        lerp(values[k + n + 1], values[k + n + 2], u - i),
        v - j,
      )
    );
  };
}
