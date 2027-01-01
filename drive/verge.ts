import * as T from "three";
import { lakeAt, lakePatch } from "./roads/reservoir.ts";
import { earthworkFor } from "./roads/earthwork-field.ts";
import { refineCoast } from "./roads/shore-patch.ts";
import { registerRelief } from "./roads/land-depth.ts";
import { streetPatch, terrainNormals } from "./roads/grid.ts";
import { waterline } from "./roads/waterline.ts";
import {
  shoreTide,
  shoreTrim,
  coastalBank,
  coastChanged,
} from "./roads/foreshore.ts";
import { terrainOrder } from "./roads/visibility.ts";
type Deck = (t: number) => number;
const dependents = new WeakMap<Deck, Set<() => void>>();

// Local coordinates and grade samples for connected out-of-trip roads.
// See continuation.ts. Don't hold onto a road graph or the height field.
const ends = new WeakMap<Deck, number[][]>();
export function setApproaches(deck: Deck, paths: number[][]) {
  if (!deck) return;
  const old = ends.get(deck),
    changed = coastChanged(deck, paths);
  if (!changed && !old && !paths.some((line) => line.length)) return;
  if (
    !changed &&
    old &&
    old.length === paths.length &&
    paths.every(
      (line, i) =>
        old[i].length === line.length && line.every((x, j) => old[i][j] === x),
    )
  )
    return;
  if (paths.some((line) => line.length)) ends.set(deck, paths);
  else ends.delete(deck);
  recut(deck);
}

const shoulder = 3.28,
  bank = 0.061;
function lowerBound(axis: number[], x: number) {
  let l = 0,
    h = axis.length;
  while (l < h) {
    const m = (l + h) >> 1;
    if (axis[m] < x) l = m + 1;
    else h = m;
  }
  return l;
}

// Preserve the cut at the active road, then trim the height field under
// its continuation. Record just the points changed by that second pass.
function outside(
  g: T.PlaneGeometry,
  deck: Deck,
  xs: number[],
  zs: number[],
  left: number,
  top: number,
  active: Float32Array,
  raised?: Float32Array,
) {
  const shore = shoreTrim(deck, xs, zs, left, top, raised);
  const changed: number[] = [];
  const v = g.getAttribute("position");
  return (reset: boolean) => {
    if (reset) {
      for (let j = changed.length - 2; j >= 0; j -= 2)
        v.setY(changed[j], changed[j + 1]);
      changed.length = 0;
      return;
    }
    shore(v, changed);
    const paths = ends.get(deck);
    if (!paths) return;
    // The lowest sample in a radius would dig a trench on an uphill
    // grade and would depend on how many links crossed the grid cell.
    const closest = new Map<
      number,
      { d: number; y: number; distance: number }
    >();
    for (const line of paths) {
      for (let i = 4; i < line.length; i += 4) {
        const width = line[i + 3];
        if (!width) continue;
        const x = line[i - 4] - left,
          z = line[i - 3] - top;
        const dx = line[i] - line[i - 4],
          dz = line[i + 1] - line[i - 3];
        const len = dx * dx + dz * dz || 1;
        const span = (width * 0.5 + shoulder) / 69,
          radius = span + bank;
        const lastX = x + Math.max(0, dx) + radius,
          lastZ = z + Math.max(0, dz) + radius;
        if (
          lastX < 0 ||
          lastZ < 0 ||
          x + Math.min(0, dx) > 128 + radius ||
          z + Math.min(0, dz) > 128 + radius
        )
          continue;
        const a = lowerBound(xs, x + Math.min(0, dx) - radius);
        const b = lowerBound(zs, z + Math.min(0, dz) - radius);
        for (let j = b; j < zs.length && zs[j] <= lastZ; j++)
          for (let k = a; k < xs.length && xs[k] <= lastX; k++) {
            const u = xs[k] - x,
              w = zs[j] - z;
            const f = T.MathUtils.clamp((u * dx + w * dz) / len, 0, 1);
            const d2 = (u - f * dx) ** 2 + (w - f * dz) ** 2;
            if (d2 >= radius * radius) continue;
            const id = j * xs.length + k;
            // Only a confirmed lower road may pass beneath the active slab.
            const below = line === paths[3];
            const score = Math.sqrt(d2) - span - (below ? 1 : 0);
            if ((closest.get(id)?.d ?? Infinity) <= score) continue;
            const base = v.getY(id);
            const y = T.MathUtils.lerp(line[i - 2], line[i + 2], f) - 0.00355;
            if (y >= base) continue;
            const h = T.MathUtils.lerp(
              y,
              base,
              T.MathUtils.smoothstep(d2, span * span, radius * radius),
            );
            closest.set(id, { d: score, y: h, distance: below ? -1 : d2 });
          }
      }
    }
    // A steep approach can double back beside the drive. Protect the
    // ribbon where it is closer than the extension. Its shoulder and
    // foundation were fitted to that grade before this second pass.
    for (let i = 0; i < active.length; i += 4) {
      const id = active[i];
      if (active[i + 2] <= (closest.get(id)?.distance ?? -1))
        closest.delete(id);
    }
    for (const [id, { y }] of closest) {
      changed.push(id, v.getY(id));
      v.setY(id, y);
    }
  };
}

// Heights can arrive after a tile was built, even while the player is
// paused. Keep the cut samples and one Float32 per vertex for comparisons.
function retain(
  g: T.PlaneGeometry,
  deck: Deck,
  points: Float32Array,
  trim: (reset: boolean) => void,
  previous: Float32Array,
  patch: ReturnType<typeof refineCoast> | ReturnType<typeof waterline>,
  rebuild?: () => boolean,
) {
  const v = g.getAttribute("position");
  const refresh = () => {
    if (rebuild?.()) return;
    // Reuse the distance scratch after construction. Comparing the
    // final cut also catches side streets or coastal claims that went
    // away, without dirtying every tile on every neighbourhood change.
    const raw = v.array;
    for (let i = 0; i < previous.length; i++) previous[i] = raw[3 * i + 1];
    trim(true);
    for (let i = 0; i < points.length; i += 4) {
      const k = points[i],
        ground = points[i + 1],
        d = points[i + 2];
      v.setY(k, cut(ground, deck(points[i + 3]), d));
    }
    trim(false);
    let i = 0;
    while (i < previous.length && previous[i] === raw[3 * i + 1]) i++;
    if (i === previous.length) return;
    patch?.update(g, false);
    v.needsUpdate = true;
    terrainNormals(g);
    g.boundingBox = null;
    g.boundingSphere = null;
  };
  const active = dependents.get(deck) ?? new Set<() => void>();
  active.add(refresh);
  dependents.set(deck, active);
  function release() {
    active.delete(refresh);
    g.removeEventListener("dispose", release);
  }
  g.addEventListener("dispose", release);
}

export function recut(deck: Deck) {
  const active = dependents.get(deck);
  // A late shore can replace one tile. Do not recut its fresh buffers
  // a second time in this pass through the live set.
  if (active) for (const refresh of [...active]) refresh();
}

// 138m base triangles can cut straight through the street on a slope.
// Refine the camera neighbourhood on a world-anchored grid, stitching back
// to the same coarse coordinates on either side of a map tile boundary.
export function streetGrid(
  left: number,
  top: number,
  cx: number,
  cz: number,
  height: (x: number, z: number) => number,
  route: {
    at: (t: number) => T.Vector3;
    deck: (t: number) => number;
    t: number;
    length: number;
  },
) {
  const axis = (a: number, c: number) => {
    const values: number[] = [];
    for (let i = 0; i < 128; i += 2) {
      const d = Math.abs(i + 1 + a - c);
      const steps = d <= 3 ? 40 : d <= 6 ? 10 : d <= 9 ? 3 : 1;
      for (let j = 0; j < steps; j++) values.push(i + (2 * j) / steps);
    }
    values.push(128);
    return values;
  };
  const xs = axis(left, cx),
    zs = axis(top, cz);
  const field = earthworkFor(height);
  const raised = field && refineCoast(xs, zs, left, top, field.rise);
  const coast = !field && shoreTide(route.deck);
  const patch =
    raised || (coast ? waterline(xs, zs, left, top, cx, cz, coast) : undefined);
  const base = field?.base ?? height;
  const lake = !field && lakeAt(route.deck, left, top);
  const basin =
    lake && !patch ? lakePatch(xs, zs, lake, cx - left, cz - top) : undefined;
  const data = patch ?? basin;
  const g = streetPatch(xs.length, zs.length, data?.vertices, data?.extra);
  const v = g.getAttribute("position"),
    uv = g.getAttribute("uv");
  for (let j = 0; j < zs.length; j++)
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i],
        z = zs[j],
        k = j * xs.length + i;
      v.setXYZ(k, x, base(left + x, top + z) + (raised?.deltas[k] ?? 0), z);
      uv.setXY(k, x / 128, 1 - z / 128);
    }
  const { at, t, length, deck } = route;
  // Select the closest point first. Repeatedly taking a lower height from
  // *every* sample in a 16 m radius used to dig a trench uphill. Project
  // onto a segment so the crossfall does not change in two-metre steps.
  const count = xs.length * zs.length;
  const distance = new Float32Array(count).fill(Infinity);
  const level = new Float32Array(count),
    fraction = level.slice();
  const start = Math.max(0, 2 * Math.floor((length * t - 480) / 2));
  const end = Math.min(length, 2 * Math.ceil((length * t + 630) / 2));
  const radius = 0.24;
  let p = at(start / length),
    y = deck(start / length);
  for (let m = start; m < end; m += 2) {
    const f = Math.min(end, m + 2) / length;
    const q = at(f),
      h = deck(f);
    const x = p.x - left,
      z = p.z - top,
      dx = q.x - p.x,
      dz = q.z - p.z;
    const len2 = dx * dx + dz * dz || 1;
    const a = lowerBound(xs, x + Math.min(0, dx) - radius);
    const b = lowerBound(zs, z + Math.min(0, dz) - radius);
    const lastX = x + Math.max(0, dx) + radius;
    const lastZ = z + Math.max(0, dz) + radius;
    for (let j = b; j < zs.length && zs[j] <= lastZ; j++)
      for (let k = a; k < xs.length && xs[k] <= lastX; k++) {
        const u = xs[k] - x,
          w = zs[j] - z;
        const s = T.MathUtils.clamp((u * dx + w * dz) / len2, 0, 1);
        const d = (u - s * dx) ** 2 + (w - s * dz) ** 2;
        const id = j * xs.length + k;
        if (d >= radius * radius || d >= distance[id]) continue;
        distance[id] = d;
        level[id] = T.MathUtils.lerp(y, h, s);
        fraction[id] = T.MathUtils.lerp(m / length, f, s);
      }
    p = q;
    y = h;
  }
  const samples: number[] = [];
  for (let i = 0; i < count; i++) {
    if (!Number.isFinite(distance[i])) continue;
    samples.push(i, v.getY(i), distance[i], fraction[i]);
    v.setY(
      i,
      cut(v.getY(i), patch ? deck(fraction[i]) : level[i], distance[i]),
    );
  }
  const points = Float32Array.from(samples);
  const outer = outside(g, deck, xs, zs, left, top, points, raised?.deltas);
  const trim = basin
    ? (reset: boolean) => {
        if (reset) basin.shape(g, true);
        outer(reset);
        if (!reset) basin.shape(g, false);
      }
    : outer;
  trim(false);
  patch?.update(g, true);
  terrainOrder(g, xs, zs, left, top, cx, cz, deck, at(t), data?.blocks);
  terrainNormals(g);
  const replace = registerRelief(deck, g, left, top);
  const onArrival =
    replace && !field && (!coast || (!lake && left === 0 && top === -384))
      ? () => {
          if ((!coast && shoreTide(deck)) || (!lake && lakeAt(deck, left, top)))
            return replace(() => streetGrid(left, top, cx, cz, height, route));
          return false;
        }
      : undefined;
  retain(
    g,
    deck,
    points,
    trim,
    basin ? new Float32Array(v.count) : distance,
    patch,
    onArrival,
  );
  return g;
}

function cut(ground: number, deck: number, d2: number) {
  // Do not raise valleys or water to the height of a bridge. Cover the
  // full 8.4 m half span plus interpolation between nearby grid vertices.
  return Math.min(
    ground,
    T.MathUtils.lerp(
      deck - 0.0018,
      ground,
      T.MathUtils.smoothstep(d2, 0.0225, 0.0576),
    ),
  );
}

// The same cut for roots, wall footings and fences, in scene metres.
export function roadGrade(level: number, near: { d: number; y: number }) {
  return cut(level / 69, near.y / 69, (near.d / 69) ** 2) * 69;
}

// The shared scenery generator places decorative vegetation beyond the
// end of the current leg using the original, uncut terrain. Its caller
// supplies the actual root coordinates to nearLane, but not to roadGrade.
// Reserve only the bank where that placement would have no support.
export function earthworkCut(
  deck: Deck,
  height: (x: number, z: number) => number,
) {
  const cell = (x: number, z: number) =>
    Math.floor(x * 2) * 65536 + Math.floor(z * 2);
  type Slice = {
    x: number;
    z: number;
    dx: number;
    dz: number;
    len: number;
    y: number;
    h: number;
    span: number;
  };
  let cells: Map<number, Slice[]> | undefined;
  // Build lazily on the first vegetation query, once the roads and the
  // terrain have been cut. Avoid scanning a path for each shrub.
  function index(paths: number[][]) {
    const map = new Map<number, Slice[]>();
    for (const line of paths)
      for (let i = 4; i < line.length; i += 4) {
        const w = line[i + 3];
        if (!w) continue;
        const x = line[i - 4],
          z = line[i - 3],
          dx = line[i] - x,
          dz = line[i + 1] - z,
          span = (w * 0.5 + shoulder) / 69;
        const slice = {
          x,
          z,
          dx,
          dz,
          span,
          len: dx * dx + dz * dz || 1,
          y: line[i - 2],
          h: line[i + 2],
        };
        const key = cell(x + dx * 0.5, z + dz * 0.5);
        const list = map.get(key);
        if (list) list.push(slice);
        else map.set(key, [slice]);
      }
    return map;
  }
  return (x: number, z: number) => {
    if (coastalBank(deck, x, z, height)) return true;
    const paths = ends.get(deck);
    if (!paths) return false;
    cells ??= index(paths);
    let level: number | undefined;
    const id = cell(x, z);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const group = cells.get(id + i * 65536 + j);
        if (!group) continue;
        for (const s of group) {
          const u = x - s.x,
            w = z - s.z;
          const f = T.MathUtils.clamp((u * s.dx + w * s.dz) / s.len, 0, 1);
          const d = (u - f * s.dx) ** 2 + (w - f * s.dz) ** 2;
          if (d > (s.span + bank + 0.024) ** 2) continue;
          level ??= height(x, z);
          // Include half a terrain sample at the edges, where the coarse
          // triangle can still be lower than the analytic cross section.
          const weight =
            1 -
            T.MathUtils.smoothstep(
              d,
              (s.span + 0.019) ** 2,
              (s.span + bank + 0.024) ** 2,
            );
          const pavement = T.MathUtils.lerp(s.y, s.h, f);
          if ((level - pavement + 0.00235) * weight * 69 > 0.4) return true;
        }
      }
    return false;
  };
}
