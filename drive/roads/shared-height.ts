// Optional shared sampler. This module is not an entry point of the school
// map or of the road-only build. Install once, before placing any scenery.
import { gradeTargets } from "./grade-targets.ts";
import { coastShelf } from "./coast-shelf.ts";
import { lowerPlain } from "./lowland.ts";
import { passGround } from "./passes.ts";
import { registerPasses } from "./bores.ts";
import { MathUtils } from "three";
import files from "./tiles.json" with { type: "json" };
import { groundRows, groundField, prepareGround } from "./ground.ts";
import { earthworkTiles, streetEarthwork } from "./earthwork.ts";
import { tide } from "./tide.ts";
import { shoreEdges } from "./foreshore.ts";
import { optionalPage } from "./supplement.ts";

type Point = { x: number; z: number };
type Height = (x: number, z: number) => number;
type Page = NonNullable<ReturnType<typeof groundRows>>;
const { lerp, smoothstep, clamp } = MathUtils;
// Projected coordinates of the islands fit the signed lower 16 bits.
const key = (x: number, z: number) => x * 65536 + z;
const available = new Set(files.h1);

function validPath(area: number, path: Point[]) {
  if (path.length < 2 || !files.heightBounds[area]) return false;
  const [left, top, right, bottom] = files.heightBounds[area];
  return path.every(
    ({ x, z }) => x >= left && z >= top && x < right && z < bottom,
  );
}

export function reliefPlan(area: number, path: Point[]) {
  if (!validPath(area, path)) return;
  let length = 0;
  const visited = new Set<number>(),
    cover = new Map<number, number>(),
    wanted = new Set<string>();
  function mark(x: number, z: number) {
    const a = Math.round(x),
      b = Math.round(z),
      id = key(a, b);
    if (visited.has(id)) return;
    visited.add(id);
    for (let i = a - 5; i <= a + 5; i++)
      for (let j = b - 5; j <= b + 5; j++) {
        const d = (i - a) ** 2 + (j - b) ** 2;
        if (d >= 36) continue;
        const k = key(i, j);
        const strength = 1 - smoothstep(d, 9, 36);
        if ((cover.get(k) ?? 0) < strength) cover.set(k, strength);
      }
    // Same 64-unit pages as the road controls. Include the fading margin,
    // the two-unit fitting support and one neighbour for interpolation.
    for (let i = Math.floor((a - 9) / 64); i <= Math.floor((a + 9) / 64); i++)
      for (
        let j = Math.floor((b - 9) / 64);
        j <= Math.floor((b + 9) / 64);
        j++
      ) {
        const tile = 7008 + i + "-" + (3472 + j);
        if (available.has(tile)) wanted.add(tile);
      }
  }
  for (let k = 0; k < path.length; k++) {
    const p = path[k],
      q = path[k - 1] ?? p;
    const d = Math.hypot(p.x - q.x, p.z - q.z);
    length += d;
    // Bound both the sampled corridor and the per-trip cache.
    if (length > 4096) return;
    const n = Math.max(1, Math.ceil(d));
    for (let j = 1; j <= n; j++)
      mark(lerp(q.x, p.x, j / n), lerp(q.z, p.z, j / n));
  }
  if (length * 69 <= 170 || !wanted.size) return;
  return { ids: [...wanted].sort(), cover };
}

type Residual = Point & { delta: number; fit: number; influence: number };
function reduce(offset: number, requested: number) {
  return clamp(requested, Math.min(0, offset), Math.max(0, offset));
}

// Remove short changes of the offset along the trip. Limit the amount
// of excavation where the road's profile could not follow the terrain.
function limitsFor(
  path: Point[],
  base: Height,
  sample: Height,
  grades?: Map<string, Page>,
) {
  const result = new Map<number, Residual[]>();
  if (path.length < 2) return result;
  // Even arc spacing keeps the result independent of route point density.
  const arc = [0];
  for (let i = 1; i < path.length; i++)
    arc.push(
      arc[i - 1] +
        Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z),
    );
  const d = arc.at(-1)!;
  if (!d) return result;
  const n = Math.ceil(d * 4),
    step = (d * 69) / n;
  const nodes = [];
  const hi = new Float64Array(n + 1),
    lo = hi.slice(),
    limit = hi.slice();
  for (let k = 0, j = 1; k <= n; k++) {
    const m = (k * d) / n;
    while (j < path.length - 1 && m > arc[j]) j++;
    const a = path[j - 1],
      b = path[j],
      t = (m - arc[j - 1]) / (arc[j] - arc[j - 1] || 1);
    const x = lerp(a.x, b.x, t),
      z = lerp(a.z, b.z, t);
    const raw = base(x, z) * 69,
      delta = sample(x, z) * 69 - raw;
    nodes.push({ x, z, raw, delta });
  }
  // A sustained ascent near successive elevation controls can be more
  // informative than a plane across the steep opposing hillside.
  const grade = grades && gradeTargets(nodes, grades, step);
  const high = grade && hi.slice(),
    low = grade && hi.slice();
  // Filter the correction, not the base field. Only attenuate, so that
  // a fixed cell, a sea-level knot or a weak fit stays protected.
  for (let i = 0; i <= n; i++) {
    let sum = 0;
    for (let j = -5; j <= 5; j++)
      sum += (6 - Math.abs(j)) * nodes[clamp(i + j, 0, n)].delta;
    const { raw, delta } = nodes[i];
    limit[i] = reduce(delta, sum / 36);
    hi[i] = lo[i] = raw + limit[i];
    if (grade && high && low)
      high[i] = low[i] =
        raw + lerp(limit[i], grade.target[i], grade.strength[i]);
  }
  // Reserve a small margin below the deck's 14.5% grade limit for
  // interpolation. Do not force the terrain to follow a floating deck.
  for (const sign of [1, -1]) {
    for (let k = sign > 0 ? 1 : n - 1; k >= 0 && k <= n; k += sign) {
      hi[k] = Math.max(hi[k], hi[k - sign] - step * 0.135);
      lo[k] = Math.min(lo[k], lo[k - sign] + step * 0.135);
      if (high && low) {
        high[k] = Math.max(high[k], high[k - sign] - step * 0.135);
        low[k] = Math.min(low[k], low[k - sign] + step * 0.135);
      }
    }
  }
  for (let k = 0; k <= n; k++) {
    const { x, z, raw, delta } = nodes[k];
    const want =
      delta < 0
        ? clamp(limit[k], Math.min(0, hi[k] - raw - 0.35), 0)
        : clamp(limit[k], 0, Math.max(0, lo[k] - raw + 0.35));
    // Index all points in range, including zeros, so a route that
    // doubles back cannot grade the same terrain twice.
    // Split the vertical residual between the measured controls and
    // the two-sided grade envelope. Never relax the deck grade.
    const fit =
      grade && high && low
        ? 0.5 * grade.target[k] + 0.25 * (high[k] + low[k]) - raw * 0.5 - delta
        : 0;
    const p = {
      x,
      z,
      delta: want - delta,
      fit,
      influence: grade?.strength[k] ?? 0,
    };
    for (let i = Math.floor(x - 2); i <= x + 2; i++)
      for (let j = Math.floor(z - 2); j <= z + 2; j++) {
        const id = key(i, j);
        const a = result.get(id);
        if (a) a.push(p);
        else result.set(id, [p]);
      }
  }
  return result;
}

// Preserve the original roof and absolute locks for hosts that only
// share h1. A host moving both portals must opt the whole scene in.
export type ReliefOptions = { portalPairs?: boolean; hillside?: boolean };
export function withRelief(
  base: Height,
  rows: Map<string, Page>,
  cover: Map<number, number>,
  path: Point[],
  options: ReliefOptions = {},
): Height {
  const field = groundField(rows);
  const shore = shoreEdges(rows);
  const signed = shore.size
    ? tide(shore, new Set(shore.keys())).signed
    : undefined;
  // Each fixed cell stores a bridge or tunnel centreline that can
  // pass anywhere within it. Never re-grade an absolute deck or move
  // just one mouth of a fitted tunnel.
  const pins = new Map<number, (Point & { m: number })[]>();
  for (const { fixed } of rows.values())
    for (const p of fixed) {
      if (p.y !== 3) continue;
      const pin = { x: p.x, z: p.z, m: base(p.x, p.z) * 69 };
      for (let i = Math.floor(p.x - 6); i <= p.x + 6; i++)
        for (let j = Math.floor(p.z - 6); j <= p.z + 6; j++) {
          const id = key(i, j);
          const prior = pins.get(id);
          if (prior) prior.push(pin);
          else pins.set(id, [pin]);
        }
    }
  // Sample the adjustment every 17.25 m, then interpolate it under the
  // finer terrain grid. Each incident cell computes identical boundary
  // knots. Retain the original shape between them and outside support.
  const n = 4;
  const cache = new Map<number, Float32Array>();
  let limits: Map<number, Residual[]> | undefined;
  // Blend the attenuations at the knots, then fade them away from
  // the trip. Cells on both sides of an edge use the same neighbours.
  function constrain(id: number, i: number, j: number, values: Float32Array) {
    const list = limits?.get(id);
    if (!list) return;
    const climb = options.hillside && list.some((p) => p.influence > 0);
    for (let k = 0; k <= n; k++)
      for (let l = 0; l <= n; l++) {
        const q = k * (n + 1) + l,
          raw = values[q] * 69;
        if (!raw && !climb) continue;
        let fit = 0,
          weight = 0;
        const x = i + k / n,
          z = j + l / n;
        let nearest = 4,
          sum = 0,
          total = 0;
        for (const p of list) {
          const d = (x - p.x) ** 2 + (z - p.z) ** 2;
          if (d >= 4) continue;
          nearest = Math.min(nearest, d);
          const w = (1 - smoothstep(d, 1, 4)) / (1 + 16 * d) ** 2;
          sum += p.delta * w;
          total += w;
          if (climb && p.influence) {
            fit += p.fit * p.influence * w;
            weight += p.influence * w;
          }
        }
        if (total) {
          const adjustment = (sum / total) * (1 - smoothstep(nearest, 0.25, 4));
          const normal = reduce(raw, raw + adjustment);
          if (!weight) {
            values[q] = normal / 69;
            continue;
          }
          // Keep a shoulder-wide plateau, feather over the adjoining
          // grid, and protect both absolute structures and the shore.
          const h = base(x, z) * 69;
          const cut = clamp(raw + fit / weight, -58, 38);
          let rate =
            (weight / total) *
            field.strength(x, z) *
            smoothstep(h, 6, 14) *
            (1 - smoothstep(nearest, 0.1, 1.41));
          if (cut > normal && signed) {
            const inland = -signed(x, z);
            rate *= lerp(
              smoothstep(inland, 69, 103.5),
              smoothstep(inland, 45, 74),
              smoothstep(h, 17, 32),
            );
          }
          for (const pin of pins.get(id) ?? [])
            rate = Math.min(
              rate,
              smoothstep(Math.hypot(x - pin.x, z - pin.z), 4, 6),
            );
          values[q] = lerp(normal, cut, rate) / 69;
        }
      }
  }
  function cell(i: number, j: number) {
    const id = key(i, j);
    let values = cache.get(id);
    if (values) return values;
    if (
      !cover.has(id) &&
      !cover.has(id + 1) &&
      !cover.has(id + 65536) &&
      !cover.has(id + 65537)
    )
      return;
    const corners = [id, id + 1, id + 65536, id + 65537];
    const mix = (q: number[], u: number, v: number) =>
      lerp(lerp(q[0], q[1], v), lerp(q[2], q[3], v), u);
    const a = corners.map((k) => cover.get(k) ?? 0);
    const guards = pins.get(id) ?? [];
    values = new Float32Array((n + 1) ** 2);
    for (let k = 0; k <= n; k++)
      for (let l = 0; l <= n; l++) {
        const u = k / n,
          v = l / n;
        const x = i + u,
          z = j + v;
        const h = base(x, z) * 69;
        const delta = field.heightAt(x, z, h);
        if (!delta) continue;
        let distance = 6,
          allowed = 58;
        for (const p of guards) {
          const d = Math.sqrt((x - p.x) ** 2 + (z - p.z) ** 2);
          if (d >= 6) continue;
          distance = Math.min(distance, d);
          // Limit the added rise or drop relative to every nearby
          // structure by the road profile's 14.5% envelope. A steeper
          // original grade is left alone. Release the limit at 4–6 cells.
          const rise = delta < 0 ? h - p.m : p.m - h;
          const room = Math.max(0, d * 69 * 0.145 + rise);
          allowed = Math.min(allowed, lerp(room, 58, smoothstep(d, 4, 6)));
        }
        // Avoid steep changes of a few metres where the different
        // DEMs still agree within the coarse network cell.
        const reliability = clamp(1.25 * (1 - 2.5 / Math.abs(delta)), 0, 1);
        const strength =
          mix(a, u, v) * reliability * smoothstep(distance, 1.3, 2.65);
        // A small wet-side change can break an entire shoulder after
        // the tide cut. Do not raise the first 69 m of shore. Return to
        // full lifts over one more cell, well beyond the grid diagonal.
        const w = delta > 0 && signed ? smoothstep(-signed(x, z), 69, 138) : 1;
        values[k * (n + 1) + l] =
          clamp(clamp(delta, -58, 38) * strength * w, -allowed, allowed) / 69;
      }
    constrain(id, i, j, values);
    cache.set(id, values);
    return values;
  }
  function sample(x: number, z: number) {
    const h = base(x, z);
    if (h <= 0) return h;
    const i = Math.floor(x),
      j = Math.floor(z);
    const values = cell(i, j);
    if (!values) return h;
    const a = (x - i) * n,
      b = (z - j) * n,
      u = Math.min(n - 1, Math.floor(a)),
      v = Math.min(n - 1, Math.floor(b));
    const k = u * (n + 1) + v;
    const d = lerp(
      lerp(values[k], values[k + 1], b - v),
      lerp(values[k + n + 1], values[k + n + 2], b - v),
      a - u,
    );
    // Shield the final surface only. Changing the route scan would
    // move unrelated terrain through the longitudinal limiter.
    const w = limits && field.deckWeight ? field.deckWeight(x, z) : 1;
    return h + clamp(d, -h * 0.97, h * 0.82) * w;
  }
  // The route scan populated some cells before the longitudinal
  // limits were known. Apply the same final step as on a cache miss.
  limits = limitsFor(path, base, sample, options.hillside ? rows : undefined);
  for (const [id, values] of cache) {
    const i = Math.round(id / 65536),
      j = id - i * 65536;
    constrain(id, i, j, values);
  }
  // The optional urban correction must reach the ground, side streets
  // and buildings together. Leave the original coarse residual unchanged.
  const pass = options.portalPairs ? passGround(base, sample, rows) : undefined;
  const shared = pass?.height ?? sample;
  const plain = rows.size ? lowerPlain(shared, cover) : undefined;
  const shoreBase = plain?.height ?? shared;
  const shelf =
    options.hillside && signed
      ? coastShelf(base, shoreBase, rows, cover, signed, field.strength, path)
      : undefined;
  const height = shelf ?? shoreBase;
  if (pass) registerPasses(height, pass);
  return prepareGround(
    height,
    rows,
    plain?.depth,
    shelf ? shoreBase : undefined,
  );
}

export async function streetHeight(
  base: Height,
  area: number,
  path: Point[],
  limitMs = 650,
  formation = streetEarthwork,
  options: ReliefOptions = {},
): Promise<Height> {
  if (!validPath(area, path) || !(limitMs > 0)) return base;
  // The host may supply its existing f1 + local reserve loader. Never
  // supersede that choice, including its fallback to the island datum.
  if (earthworkTiles(area, path).length) {
    try {
      return await formation(base, area, path, limitMs);
    } catch {
      return base;
    }
  }
  const deadline = performance.now() + limitMs;
  const plan = reliefPlan(area, path);
  if (!plan || performance.now() >= deadline) return base;
  const controller = new AbortController();
  const timeout = new Promise<undefined>((resolve) =>
    controller.signal.addEventListener("abort", () => resolve(undefined), {
      once: true,
    }),
  );
  const timer = setTimeout(
    () => controller.abort(),
    Math.max(0, deadline - performance.now()),
  );
  try {
    const pages = await Promise.race([
      Promise.all(
        plan.ids.map(async (id) =>
          groundRows(id, await optionalPage("h1", id, controller.signal)),
        ),
      ),
      timeout,
    ]);
    if (!pages || pages.some((p) => !p) || performance.now() > deadline)
      return base;
    const rows = new Map(plan.ids.map((id, i) => [id, pages[i]!]));
    const sample = withRelief(base, rows, plan.cover, path, options);
    return performance.now() > deadline ? base : sample;
  } catch {
    return base;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
