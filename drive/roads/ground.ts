import { BufferAttribute, MathUtils, type BufferGeometry } from "three";
import upperSpans from "./through-arch.json" with { type: "json" };
import levelGround from "./level-ground.json" with { type: "json" };
import { cornerGrades } from "./corner-grades.ts";
import { smoothProfile } from "../profile.ts";
import { recut } from "../verge.ts";
import { corridor } from "./corridor.ts";
import { registerShore } from "./foreshore.ts";
import { changedDeck } from "./grades.ts";
import { earthworkFor } from "./earthwork-field.ts";
import { cacheApproaches } from "./landings.ts";

type Node = { x: number; z: number; y: number };
const key = (x: number, z: number) => x * 65536 + z;
type Page = {
  nodes: Node[];
  fixed: Node[];
  coast: number[];
  reefs?: Map<number, number>;
};
export function groundRows(id: string, packet?: unknown[]): Page | undefined {
  if (
    !packet ||
    (packet.length !== 5 && packet.length !== 6) ||
    packet[0] !== 1 ||
    packet[1] !== id ||
    !/^\d{4}-\d{4}$/.test(id)
  )
    return;
  const packed = packet[2];
  if (
    !Array.isArray(packed) ||
    !Array.isArray(packet[3]) ||
    !(packed.length + packet[3].length) ||
    packet[3].length > 4096 ||
    packed.length % 2 ||
    packed.length > 8192
  )
    return;
  const [column, row] = id.split("-").map(Number);
  const nodes: Node[] = [];
  let previous = -1;
  for (let i = 0; i < packed.length; i += 2) {
    if (!Number.isSafeInteger(packed[i])) return;
    const next = previous + packed[i],
      h = packed[i + 1];
    if (
      !(packed[i] > 0) ||
      next >= 262144 ||
      next >> 6 === previous >> 6 ||
      !Number.isSafeInteger(h) ||
      h < -500 ||
      h > 5500
    )
      return;
    nodes.push({
      x: 64 * (column - 7008) + (next >> 12) + (((next >> 3) & 7) + 0.5) / 8,
      z: 64 * (row - 3472) + ((next >> 6) & 63) + ((next & 7) + 0.5) / 8,
      y: h * 0.1,
    });
    previous = next;
  }
  const fixed: Node[] = [];
  previous = -1;
  for (const k of packet[3]) {
    if (
      !Number.isSafeInteger(k) ||
      k < 1 ||
      k >= 16384 ||
      !(k & 3) ||
      k >> 2 <= previous >> 2
    )
      return;
    fixed.push({
      x: (column - 7008) * 64 + (k >> 8) + 0.5,
      z: (row - 3472) * 64 + ((k >> 2) & 63) + 0.5,
      y: k & 3,
    });
    previous = k;
  }
  // Directed shore fragments at a little over 2 m resolution. The
  // midpoint is in this quadrant. Either end may lie just outside.
  const points = packet[4];
  if (
    !Array.isArray(points) ||
    points.length % 4 ||
    points.length > 16384 ||
    !points.every(Number.isSafeInteger)
  )
    return;
  const coast: number[] = [];
  for (let i = 0; i < points.length; i += 4) {
    const x = points[i],
      z = points[i + 1],
      dx = points[i + 2],
      dz = points[i + 3];
    if (
      x < -17 ||
      x > 2065 ||
      z < -17 ||
      z > 2065 ||
      (!dx && !dz) ||
      dx * dx + dz * dz > 34 * 34 ||
      x + dx * 0.5 < -0.5 ||
      x + dx * 0.5 > 2048.5 ||
      z + dz * 0.5 < -0.5 ||
      z + dz * 0.5 > 2048.5
    )
      return;
    coast.push(
      64 * (column - 7008) + x / 32,
      64 * (row - 3472) + z / 32,
      dx / 32,
      dz / 32,
    );
  }
  // Optional local DEM caps on closed, road-free offshore rings.
  // An index addresses the same coast array, not a different tile.
  if (packet.length === 5) return { nodes, fixed, coast };
  const caps = packet[5];
  if (
    !Array.isArray(caps) ||
    !caps.length ||
    caps.length % 2 ||
    caps.length > coast.length / 2
  )
    return;
  const reefs = new Map<number, number>();
  for (let k = 0; k < caps.length; k += 2) {
    const i = caps[k],
      dm = caps[k + 1];
    if (
      !Number.isSafeInteger(i) ||
      i < 0 ||
      4 * i >= coast.length ||
      (k > 0 && i <= caps[k - 2]) ||
      !Number.isSafeInteger(dm) ||
      dm < 4 ||
      dm > 804
    )
      return;
    reefs.set(i, dm * 0.1);
  }
  return { nodes, fixed, coast, reefs };
}

// The island datum is shared with buildings, side roads and short
// trips. Ground samples beneath an arch cannot determine its deck. Keep
// that datum through the walks and blend gently into adjoining terrain.
function deckProtection(rows: Map<string, Page>) {
  const spans = upperSpans
    .filter(({ line: [x, z] }) =>
      rows.has(`${7008 + Math.floor(x / 8192)}-${3472 + Math.floor(z / 8192)}`),
    )
    .map(({ line: [x, z, u, v], width }) => {
      const d = Math.hypot(u - x, v - z);
      return {
        x: x / 128,
        z: z / 128,
        dx: (u - x) / d,
        dz: (v - z) / d,
        length: (d * 69) / 128,
        half: width / 2 + 1.5,
      };
    });
  if (!spans.length) return;
  return (x: number, z: number) => {
    let weight = 1;
    for (const a of spans) {
      const u = (x - a.x) * 69,
        v = (z - a.z) * 69;
      const m = u * a.dx + v * a.dz,
        r = Math.abs(u * a.dz - v * a.dx);
      const end = Math.max(-m, m - a.length);
      if (end >= 52 || r >= 40) continue;
      // The 7 m half-window of the last blur reaches past the
      // abutments. Fade over about three shared grid intervals along
      // the road, two across, keeping the adjustment at nearby junctions.
      const along = 1 - MathUtils.smoothstep(end, 9, 52);
      const across = 1 - MathUtils.smoothstep(r, a.half, 40);
      weight = Math.min(weight, 1 - along * across);
    }
    return weight;
  };
}

// Compare the broad island mesh with nearby ground controls along the
// network. Keep the compact support smooth at its rim, and return to the
// existing terrain rather than extrapolating across missing coastlines.
export function groundField(rows: Map<string, Page>) {
  const cells = new Map<number, Node>();
  const guards = new Map<number, Node[]>();
  for (const { nodes, fixed } of rows.values()) {
    for (const n of nodes) cells.set(key(Math.floor(n.x), Math.floor(n.z)), n);
    for (const n of fixed) {
      const id = key(Math.floor(n.x / 4), Math.floor(n.z / 4));
      if (!guards.has(id)) guards.set(id, []);
      guards.get(id)!.push(n);
    }
  }
  const radius = [0, 1.2, 1.75, 1.65];
  function strength(x: number, z: number) {
    let t = 1;
    for (let i = Math.floor((x - 5.2) / 4); i <= Math.floor((x + 5.2) / 4); i++)
      for (
        let j = Math.floor((z - 5.2) / 4);
        j <= Math.floor((z + 5.2) / 4);
        j++
      ) {
        const group = guards.get(key(i, j));
        if (!group) continue;
        for (const n of group) {
          const r = radius[n.y];
          const d = (x - n.x) ** 2 + (z - n.z) ** 2;
          if (d < r * r) return 0;
          if (d < (r + 1.5) ** 2)
            t = Math.min(t, MathUtils.smoothstep(Math.sqrt(d), r, r + 1.5));
        }
      }
    return t;
  }
  const heightAt = (x: number, z: number, base: number) => {
    let total = 0,
      wx = 0,
      wz = 0,
      wh = 0,
      xx = 0,
      zz = 0,
      xz = 0,
      xh = 0,
      zh = 0,
      best = 4;
    for (let i = Math.floor(x) - 2; i <= Math.floor(x) + 2; i++)
      for (let j = Math.floor(z) - 2; j <= Math.floor(z) + 2; j++) {
        const n = cells.get(key(i, j));
        if (!n) continue;
        const a = n.x - x,
          b = n.z - z,
          d = a * a + b * b;
        if (d >= 4) continue;
        // Local plane with a small ridge penalty. Across the coast points
        // can be collinear. Without regularisation the crossfall explodes.
        const w = Math.exp(-d * 2.2) * (1 - MathUtils.smoothstep(d, 2, 4));
        best = Math.min(d, best);
        total += w;
        wx += w * a;
        wz += w * b;
        wh += w * n.y;
        xx += w * a * a;
        zz += w * b * b;
        xz += w * a * b;
        xh += w * a * n.y;
        zh += w * b * n.y;
      }
    if (!total) return;
    wx /= total;
    wz /= total;
    wh /= total;
    xx = xx / total - wx * wx + 0.021;
    zz = zz / total - wz * wz + 0.021;
    xz = xz / total - wx * wz;
    xh = xh / total - wx * wh;
    zh = zh / total - wz * wh;
    const det = xx * zz - xz * xz;
    const level =
      wh - ((xh * zz - zh * xz) * wx + (zh * xx - xh * xz) * wz) / det;
    const trust = 1 - MathUtils.smoothstep(best, 0.75, 2.78);
    if (trust > 0) return (level - base) * trust;
  };
  return { strength, heightAt, deckWeight: deckProtection(rows) };
}

// Two passes of a moving average. Very long legs can have 100k stations.
function blur(values: Float64Array, reach: number) {
  const n = values.length;
  const r = Math.min(reach, n - 1);
  const out = new Float64Array(n);
  let sum = values[0] * (r + 1);
  for (let i = 1; i <= r; i++) sum += values[i];
  for (let i = 0; i < n; i++) {
    out[i] = sum / (2 * r + 1);
    sum += values[Math.min(n - 1, i + r + 1)] - values[Math.max(0, i - r)];
  }
  return out;
}

export function restoreShape(
  shift: Float64Array,
  step: number,
  strength: Float64Array,
  riseLimits?: Float32Array,
) {
  // Remove the long drift from the correction. The player and most
  // façades still share the island datum. Prefer a shallow cut to raising
  // the road above the entrances. Keep both sides of an end connection.
  const span = Math.ceil(73 / step);
  const average = blur(blur(shift, span), span);
  const local = Float64Array.from(shift, (v, i) => Math.abs(v - average[i]));
  const movement = blur(blur(local, span), span);
  const weighted = Float64Array.from(shift, (v, i) => {
    // A large, persistent vertical discrepancy cannot safely be paid
    // off on the ribbon alone. Keep its sign and a small fraction of
    // the trend. On nearly level ground avoid adding a false crest.
    const residual = v - average[i];
    const rise =
      residual +
      MathUtils.clamp(v * 0.61, -1.27, 0.22) -
      Math.min(0.62, movement[i]);
    const high = MathUtils.smoothstep(average[i], 5, 15);
    const deep = MathUtils.smoothstep(-average[i], 11, 23);
    const local = MathUtils.clamp(rise, -2.7, 0.65);
    const valley = MathUtils.clamp(v * 0.14, -3.45, 0);
    const hill = 0.39 + 0.21 * Math.tanh(residual);
    const changed = MathUtils.lerp(
      MathUtils.lerp(local, hill, high),
      valley,
      deep,
    );
    const amount =
      strength[i] *
      changed *
      MathUtils.smoothstep(Math.abs(average[i]) + movement[i], 0.3, 2.15);
    return riseLimits ? Math.min(amount, riseLimits[i]) : amount;
  });
  const radius = Math.ceil(7 / step);
  return blur(blur(weighted, radius), radius);
}

type Height = (x: number, z: number) => number;

// A host can prepare the same controls before placing streets and buildings.
// Retain them only for the lifetime of that shared sampler, never globally.
const prepared = new WeakMap<Height, ReadonlyMap<string, Page>>();
// The optional host may already have lowered the entire neighbourhood.
// Fit h1 in its original datum, or an absolute coarse control can undo
// that change on the main ribbon alone, above the joining side streets.
const adjustment = new WeakMap<
  Height,
  { depth?: Height; shelfBase?: Height }
>();
export function prepareGround(
  height: Height,
  rows: ReadonlyMap<string, Page>,
  depthMetres?: Height,
  shelfBase?: Height,
) {
  if (depthMetres || shelfBase)
    adjustment.set(height, { depth: depthMetres, shelfBase });
  prepared.set(height, rows);
  return height;
}
function apply(
  g: BufferGeometry,
  length: number,
  rows: Map<string, Page>,
  height?: Height,
) {
  const p = g.attributes.position as BufferAttribute;
  const last = p.count / 2 - 1,
    step = length / last;
  const sample = groundField(rows);
  const coastal = registerShore(g, length, rows, height);
  const base = Float64Array.from({ length: last + 1 }, (_, i) =>
    g.userData.initialDeck(i / last),
  );
  const { depth, shelfBase } = (height && adjustment.get(height)) ?? {};
  const fine = height && earthworkFor(height);
  const distance = fine && new Float32Array(last + 1).fill(Infinity);
  const shift = new Float64Array(last + 1);
  const strength = shift.slice();
  let any = false;
  const levels: Record<number, number> = levelGround;
  let riseLimits: Float32Array | undefined;
  for (let i = 0; i <= last; i++) {
    const j = 2 * i;
    const x = (p.getX(j) + p.getX(j + 1)) * 0.5;
    const z = (p.getZ(j) + p.getZ(j + 1)) * 0.5;
    if (distance && fine && fine.rise(x, z) * 69 > 0.12) distance[i] = 0;
    const prior = 69 * base[i] + (depth?.(x, z) ?? 0);
    const delta = sample.heightAt(x, z, prior - 0.138);
    if (delta === undefined) continue;
    shift[i] = delta;
    strength[i] =
      sample.strength(x, z) *
      (sample.deckWeight?.(x, z) ?? 1) *
      (1 - (coastal?.[i] ?? 0)) *
      MathUtils.smoothstep(Math.min(i, last - i) * step, 34, 120);
    // The shared shelf was fitted to the same h1 observations. A
    // second local correction on the ribbon alone can carve a dip.
    if (height && shelfBase && strength[i]) {
      const raised = (height(x, z) - shelfBase(x, z)) * 69;
      strength[i] *= 1 - MathUtils.smoothstep(raised, 0.12, 1.2);
    }
    if (strength[i] && delta) any = true;
    // A coarse positive residual can put the entire junction, including
    // its adjoining walks, above every local ground sample. At a fully
    // supported inland cell use the finer block median as a ceiling for
    // added height only. Leave the base, cuts and structural fits intact.
    if (!fine && strength[i] === 1 && delta > 0) {
      const dm = levels[key(Math.floor(x), Math.floor(z))];
      if (dm !== undefined) {
        riseLimits ??= new Float32Array(last + 1).fill(Infinity);
        riseLimits[i] = Math.max(0, dm * 0.1 + 0.138 - prior);
      }
    }
  }
  if (distance) {
    // The fine terrain is already shared by every street object. Feeding
    // its lift back through a coarser residual could carve a trench when
    // the separate bridge packet fails. Respect the filter's two radii,
    // and taper at the edge rather than switching datum at a sample.
    for (let i = 1; i <= last; i++)
      distance[i] = Math.min(distance[i], distance[i - 1] + step);
    for (let i = last - 1; i >= 0; i--)
      distance[i] = Math.min(distance[i], distance[i + 1] + step);
    for (let i = 0; i <= last; i++) {
      const use = MathUtils.smoothstep(distance[i], 16, 67);
      shift[i] *= use;
      strength[i] *= use;
    }
  }
  cacheApproaches(g, step, base, shift);
  const delta = any && restoreShape(shift, step, strength, riseLimits);
  if (!delta || !delta.some((v) => Math.abs(v) > 0.001)) {
    if (coastal) recut(g.userData.deck);
    return;
  }
  const adjusted = Array.from(base, (v, i) => v + delta[i] / 69);
  const y = cornerGrades(p.array, smoothProfile(adjusted, step), step);
  for (let i = 0; i <= last; i++) {
    p.setY(2 * i, y[i]);
    p.setY(2 * i + 1, y[i]);
  }
  const data = g.userData;
  data.terrainShift = delta;
  data.initialDeck = (t: number) => {
    const k = MathUtils.clamp(t, 0, 1) * last;
    const i = Math.floor(k);
    return MathUtils.lerp(
      Math.fround(y[i]),
      Math.fround(y[Math.min(last, i + 1)]),
      k - i,
    );
  };
  data.gradeRevision = (data.gradeRevision ?? 0) + 1;
  changedDeck(g, 0, last);
}

export function groundPlan(refresh: () => void, height?: Height) {
  return corridor(
    "h1",
    5.2,
    refresh,
    (g, length) =>
      length > 170 &&
      !!g.userData.relief &&
      !["ready", "fallback"].includes(g.userData.reliefStatus),
    groundRows,
    (g, pages) => {
      g.userData.reliefPages = pages;
      g.userData.reliefStatus = "loading";
    },
    (g, length, rows) => {
      if (rows) apply(g, length, rows, height);
      g.userData.reliefStatus = rows ? "ready" : "fallback";
    },
    height && prepared.get(height),
  );
}
