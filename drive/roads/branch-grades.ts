import { seatMouths } from "./seat-mouth.ts";
// The island height field is much coarser than a road. Blending a cut
// back to that field over a fixed width can turn a parallel street into a
// retaining wall. Work in the final triangles, including adaptive samples.
const limit = 0.18;
export const FREE = 0,
  FIXED = 1,
  STRUCTURE = 2;

function steep(p: number[], a: number, b: number, c: number) {
  const x = Math.fround(p[3 * a]),
    z = Math.fround(p[3 * a + 2]);
  const ux = Math.fround(p[3 * b]) - x,
    uz = Math.fround(p[3 * b + 2]) - z;
  const vx = Math.fround(p[3 * c]) - x,
    vz = Math.fround(p[3 * c + 2]) - z;
  const dy = p[3 * b + 1] - p[3 * a + 1],
    ey = p[3 * c + 1] - p[3 * a + 1];
  const det = ux * vz - uz * vx;
  return (
    Math.abs(det) > 1e-8 &&
    (dy * vz - ey * uz) ** 2 + (ey * ux - dy * vx) ** 2 > (limit * det) ** 2
  );
}

type Face = {
  a: number;
  b: number;
  c: number;
  n: number;
  ux: number;
  uz: number;
  vx: number;
  vz: number;
  det: number;
};
type Sample = { i: number; x: number; z: number; weight: number };
type Plane = {
  points: Sample[];
  mass: number;
  xx: number;
  zz: number;
  xz: number;
  det: number;
};

// Weighted least squares over the complete terminal cells, including
// any adaptive triangulation. The XZ covariance is constant for all
// slope passes. Use the same rounded horizontal positions as WebGL.
function fitMouths(
  zones: number[][],
  p: number[],
  map: Int32Array,
  state: number[],
  distance: Uint8Array,
  y: Float64Array,
) {
  const planes: Plane[] = [];
  for (const group of zones) {
    const vertices = [...new Set(group.map((i) => map[i]))];
    if (
      vertices.some((i) => state[i] === STRUCTURE) ||
      !vertices.some((i) => distance[i] === 0)
    )
      continue;
    // Through-road samples have high leverage but never move. A pinned
    // ribbon can have a real vertical curve, so averaging only its level
    // (ignoring its direction) creates a step on the outer shoulder.
    const points = vertices.map((i) => ({
      i,
      x: Math.fround(p[3 * i]),
      z: Math.fround(p[3 * i + 2]),
      weight: state[i] === FREE ? 1 : 64,
    }));
    let x = 0,
      z = 0,
      mass = 0;
    for (const r of points) {
      x += r.x * r.weight;
      z += r.z * r.weight;
      mass += r.weight;
    }
    let xx = 0,
      zz = 0,
      xz = 0;
    for (const r of points) {
      r.x -= x / mass;
      r.z -= z / mass;
      xx += r.x * r.x * r.weight;
      zz += r.z * r.z * r.weight;
      xz += r.x * r.z * r.weight;
    }
    const det = xx * zz - xz * xz;
    if (det > 1e-14) planes.push({ points, mass, xx, zz, xz, det });
  }
  return () => {
    for (const { points, mass, xx, zz, xz, det } of planes) {
      let xy = 0,
        zy = 0,
        h = 0;
      for (const r of points) {
        const level = y[r.i] * r.weight;
        h += level;
        xy += r.x * level;
        zy += r.z * level;
      }
      const dx = (zz * xy - xz * zy) / det,
        dz = (xx * zy - xz * xy) / det;
      // Reserve some of the 18% grade budget for turning off the plane.
      const scale = Math.min(1, 0.12 / Math.hypot(dx, dz));
      for (const r of points)
        if (state[r.i] === FREE)
          y[r.i] = h / mass + scale * (dx * r.x + dz * r.z);
    }
  };
}

export function easeBranches(
  p: number[],
  ids: number[],
  state: number[],
  pairs: number[],
  height: (x: number, z: number) => number,
  mouths: Iterable<number[]> = [],
  cells?: Map<number, [number, number]>,
) {
  const seeds: number[] = [];
  // Don't build the constraint graph in flat neighbourhoods.
  for (let j = 0; j < ids.length; j += 3) {
    const a = ids[j],
      b = ids[j + 1],
      c = ids[j + 2];
    if (
      (state[a] < FIXED || state[b] < FIXED || state[c] < FIXED) &&
      steep(p, a, b, c)
    ) {
      seeds.push(a, b, c);
    }
  }
  // Unmitred road ends overlap without sharing vertices. Check only ends
  // with the same recorded node, all free to follow the cut. Widths and
  // bearings can differ, so compare the centres, not individual corners.
  const joints: number[][] = [];
  const zones: number[][] = [];
  // Each extended tip can be up to 0.38 m beyond the node. Two
  // opposite 18% grades already separate those tips by 13.7 cm.
  // Give that geometry some room before cutting the whole junction.
  const allowance = limit / 69;
  for (const group of mouths) {
    // Only whole ground-level junctions with a free arm. Ignore
    // separate levels, even when the XZ centre happens to coincide.
    if (
      cells &&
      group.length >= 3 &&
      group.some((k) => state[k] === FREE || state[k + 1] === FREE) &&
      !group.some((k) => state[k] === STRUCTURE || state[k + 1] === STRUCTURE)
    ) {
      let low = Infinity,
        high = -Infinity;
      const vertices = new Set<number>();
      for (const k of group) {
        const cell = cells.get(k);
        if (!cell) continue;
        for (let i = cell[0]; i < cell[1]; i++) {
          const j = ids[i];
          vertices.add(j);
          low = Math.min(low, p[j * 3 + 1]);
          high = Math.max(high, p[j * 3 + 1]);
        }
      }
      const rows = [...vertices];
      if (!rows.some((k) => state[k] === STRUCTURE)) {
        zones.push(rows);
        if (high - low > 0.135 / 69)
          for (const k of group) seeds.push(k, k + 1);
      }
    }
    if (
      group.length < 2 ||
      group.some((k) => state[k] !== FREE || state[k + 1] !== FREE)
    )
      continue;
    joints.push(group);
    let min = Infinity,
      max = -Infinity;
    for (const k of group) {
      const mid = (p[k * 3 + 1] + p[k * 3 + 4]) * 0.5;
      min = Math.min(min, mid);
      max = Math.max(max, mid);
    }
    if (max - min > allowance) for (const k of group) seeds.push(k, k + 1);
  }
  if (seeds.length) {
    // A short link may bring the neighbouring bend into the terminal
    // cell. Include both ends of that unmitred seam in the same fit.
    const tails = new Map<number, number[]>();
    for (const ends of joints)
      if (ends.length === 2) for (const k of ends) tails.set(k, ends);
    for (const zone of zones) {
      const seen = new Set(zone);
      for (const j of seen) {
        const ends = tails.get(j);
        if (!ends) continue;
        for (const k of ends) seen.add(k).add(k + 1);
      }
      zone.splice(0, zone.length, ...seen);
    }

    const y = new Float64Array(state.length),
      map = new Int32Array(state.length);
    // Merge equal mitres and adaptive samples only at the same elevation.
    // A numeric hash avoids allocating thousands of coordinate strings on
    // each tile change. The key is only a probe. Check all three rounded
    // coordinates so distant islands and overlapping levels never alias.
    let size = 16;
    while (size < state.length * 2) size *= 2;
    const shared = new Int32Array(size);
    for (let i = 0; i < state.length; i++) {
      const j = 3 * i;
      const x = Math.round(p[j] * 1e6),
        h = Math.round(p[j + 1] * 1e6),
        z = Math.round(p[j + 2] * 1e6);
      let slot =
        (Math.imul(x, 73856093) ^
          Math.imul(z, 19349663) ^
          Math.imul(h, 83492791)) &
        (size - 1);
      y[i] = p[j + 1];
      while (shared[slot]) {
        const m = (shared[slot] - 1) * 3;
        if (
          Math.round(p[m] * 1e6) === x &&
          Math.round(p[m + 1] * 1e6) === h &&
          Math.round(p[m + 2] * 1e6) === z
        )
          break;
        slot = (slot + 1) & (size - 1);
      }
      if (!shared[slot]) shared[slot] = i + 1;
      const other = shared[slot] - 1;
      state[other] = Math.max(state[other], state[i]);
      map[i] = other;
    }
    const low = new Float64Array(state.length).fill(Infinity);
    for (const i of seeds) if (state[map[i]] < FIXED) low[map[i]] = y[map[i]];
    const faces: Face[] = [];
    for (let j = 0; j < ids.length; j += 3) {
      let a = map[ids[j]],
        b = map[ids[j + 1]],
        c = map[ids[j + 2]];
      const n =
        +(state[a] >= FIXED) + +(state[b] >= FIXED) + +(state[c] >= FIXED);
      if (n === 3) continue;
      // Move locks to the first n slots.
      if (state[b] >= FIXED && state[a] < FIXED) [a, b] = [b, a];
      if (state[c] >= FIXED) {
        if (state[a] < FIXED) [a, c] = [c, a];
        else [b, c] = [c, b];
      }
      const x = Math.fround(p[3 * a]),
        z = Math.fround(p[3 * a + 2]);
      const ux = Math.fround(p[3 * b]) - x,
        uz = Math.fround(p[3 * b + 2]) - z;
      const vx = Math.fround(p[3 * c]) - x,
        vz = Math.fround(p[3 * c + 2]) - z;
      const det = ux * vz - uz * vx;
      if (Math.abs(det) < 1e-8) continue;
      faces.push({ a, b, c, n, ux, uz, vx, vz, det });
    }
    // Extend a cut over the connected road as far as the natural level
    // requires, including the first section beyond the projection radius.
    function edge(a: number, b: number, w: number) {
      if (state[b] < FIXED && low[a] + w < Math.min(low[b], y[b]))
        low[b] = low[a] + w;
      if (state[a] < FIXED && low[b] + w < Math.min(low[a], y[a]))
        low[a] = low[b] + w;
    }
    function extend({ a, b, c, ux, uz, vx, vz }: Face) {
      if (
        !Number.isFinite(low[a]) &&
        !Number.isFinite(low[b]) &&
        !Number.isFinite(low[c])
      )
        return;
      edge(a, b, 0.126 * Math.sqrt(ux * ux + uz * uz));
      edge(a, c, 0.126 * Math.sqrt(vx * vx + vz * vz));
      edge(b, c, 0.126 * Math.sqrt((ux - vx) ** 2 + (uz - vz) ** 2));
    }
    const seams = joints
      .map((group) => group.flatMap((k) => [map[k], map[k + 1]]))
      .filter((ends) => ends.every((i) => state[i] === FREE));
    const active = new Set<number[]>();
    function spread(ends: number[]) {
      let min = Infinity,
        max = -Infinity;
      for (let k = 0; k < ends.length; k += 2) {
        const a = ends[k],
          b = ends[k + 1];
        const u = Math.min(low[a], y[a]),
          v = Math.min(low[b], y[b]);
        const mid = (u + v) * 0.5;
        min = Math.min(min, mid);
        max = Math.max(max, mid);
      }
      if (max - min <= allowance && !active.has(ends)) return;
      active.add(ends);
      for (let k = 0; k < ends.length; k += 2) {
        const a = ends[k],
          b = ends[k + 1];
        const u = Math.min(low[a], y[a]),
          v = Math.min(low[b], y[b]);
        if ((u + v) * 0.5 - min > 0.01 / 69) {
          low[a] = Math.min(u, min);
          low[b] = Math.min(v, min);
        }
      }
    }
    // Let the ordinary cuts settle before transferring their grades
    // across a T. Keep a bounded second sweep only for actual gaps.
    for (let i = 0; i < 12; i++) {
      if (i >= 6) {
        for (const ends of seams) spread(ends);
        if (!active.size) break;
      }
      for (let j = 0; j < faces.length; j++)
        extend(faces[i % 2 ? faces.length - 1 - j : j]);
    }
    // Relax the affected faces and their neighbours. A steep side street
    // elsewhere in this tile must never change this road when it enters
    // or leaves the draw window.
    const distance = new Uint8Array(state.length).fill(255);
    for (let i = 0; i < state.length; i++) {
      if (state[i] >= FIXED || low[i] === Infinity) continue;
      y[i] = Math.min(y[i], low[i]);
      distance[i] = 0;
    }
    const affected: Face[] = [];
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < faces.length; j++) {
        const { a, b, c } = faces[pass ? faces.length - j - 1 : j];
        const d = 1 + Math.min(distance[a], distance[b], distance[c]);
        if (d > 12) continue;
        if (state[a] < FIXED && d < distance[a]) distance[a] = d;
        if (state[b] < FIXED && d < distance[b]) distance[b] = d;
        if (state[c] < FIXED && d < distance[c]) distance[c] = d;
      }
    }
    for (const f of faces)
      if (Math.min(distance[f.a], distance[f.b], distance[f.c]) < 12)
        affected.push(f);
    let changed = false;
    const match = fitMouths(zones, p, map, state, distance, y);
    match();
    function sweep(f: Face) {
      const { a, b, c, n, ux, uz, vx, vz, det } = f;
      const dh = y[b] - y[a],
        eh = y[c] - y[a];
      const q = (dh * vz - eh * uz) ** 2 + (eh * ux - dh * vx) ** 2;
      if (q <= (limit * det) ** 2 * 1.00001) return;
      changed = true;
      if (n === 2) {
        // The held edge fixes one component of the gradient. Spend only
        // the remaining slope budget perpendicular to the edge.
        const d2 = ux * ux + uz * uz;
        const mid = y[a] + ((ux * vx + uz * vz) / d2) * dh;
        const span =
          (Math.sqrt(Math.max(0, limit * limit * d2 - dh * dh)) *
            Math.abs(det)) /
          d2;
        y[c] = Math.min(mid + span, Math.max(mid - span, y[c]));
      } else {
        // Project against the current tangent plane of the slope cone.
        // Only the out-of-plane component is excessive on a long sliver.
        const u = dh * vz - eh * uz,
          v = eh * ux - dh * vx;
        const bgrad = u * vz - v * vx,
          cgrad = v * ux - u * uz;
        const agrad = n ? 0 : -bgrad - cgrad;
        const d = agrad * agrad + bgrad * bgrad + cgrad * cgrad;
        if (d < 1e-32) return;
        const scale = (q - limit * Math.abs(det) * Math.sqrt(q)) / d;
        y[a] -= agrad * scale;
        y[b] -= bgrad * scale;
        y[c] -= cgrad * scale;
      }
    }
    for (let iter = 0; iter < 32; iter++) {
      changed = false;
      for (let j = 0; j < affected.length; j++)
        sweep(affected[iter % 2 ? affected.length - 1 - j : j]);
      // Preserve the crossfall of each arm while aligning the centres.
      for (const ends of active) {
        let sum = 0;
        for (const i of ends) sum += y[i];
        const h = sum / ends.length;
        for (let k = 0; k < ends.length; k += 2) {
          const a = ends[k],
            b = ends[k + 1];
          const d = h - (y[a] + y[b]) * 0.5;
          if (Math.abs(d) > 1e-6) changed = true;
          y[a] += d;
          y[b] += d;
        }
      }
      match();
      if (!changed) break;
    }
    if (cells?.size) seatMouths(p, ids, state, pairs, cells, map, y);
    for (let i = 0; i < state.length; i++)
      if (state[map[i]] < FIXED) p[i * 3 + 1] = y[map[i]];
  }
  // Give the soil cut the same surface as the finished triangles.
  const above = (j: number) => height(p[j], p[j + 2]) - p[j + 1] > 0.02 / 69;
  const cuts: number[] = [];
  for (let k = 0; k < pairs.length; k += 2) {
    const a = pairs[k] * 3,
      b = pairs[k + 1] * 3;
    const first = pairs[k],
      last = pairs[k + 1];
    if (
      Math.max(state[first], state[first + 1], state[last], state[last + 1]) >=
        STRUCTURE ||
      Math.min(state[first], state[first + 1], state[last], state[last + 1]) >=
        FIXED
    )
      continue;
    const c = a + 3,
      d = b + 3;
    if (!above(a) && !above(b) && !above(c) && !above(d)) continue;
    // Keep at least 10 cm of the 24.5 cm soil allowance under the
    // lower edge. Using that edge alone leaves the uphill kerb floating.
    const center = (j: number, w: number) =>
      cuts.push(
        (p[j] + p[j + 3]) / 2,
        (p[j + 2] + p[j + 5]) / 2,
        (p[j + 1] + p[j + 4]) * 0.5 -
          Math.max(0, Math.abs(p[j + 1] - p[j + 4]) * 0.5 - 0.137 / 69),
        w,
      );
    center(a, 0);
    center(b, 69 * Math.hypot(p[b] - p[d], p[b + 2] - p[d + 2]));
  }
  return cuts;
}
