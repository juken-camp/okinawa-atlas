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
export function easeBranches(
  p: number[],
  ids: number[],
  state: number[],
  pairs: number[],
  height: (x: number, z: number) => number,
  mouths: Iterable<number[]> = [],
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
  // Each extended tip can be up to 0.38 m beyond the node. Two
  // opposite 18% grades already separate those tips by 13.7 cm.
  // Give that geometry some room before cutting the whole junction.
  const allowance = limit / 69;
  for (const group of mouths) {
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
    const y = new Float64Array(state.length),
      map = new Int32Array(state.length);
    const shared = new Map<string, number>();
    // Mitres and midpoint vertices on neighbouring strips can be duplicates.
    // Keep two roads on different levels independent.
    for (let i = 0; i < state.length; i++) {
      const j = 3 * i;
      const key =
        Math.round(p[j] * 1e6) +
        ":" +
        Math.round(p[j + 2] * 1e6) +
        ":" +
        Math.round(p[j + 1] * 1e6);
      const other = shared.get(key);
      y[i] = p[j + 1];
      if (other === undefined) {
        shared.set(key, i);
        map[i] = i;
      } else {
        state[other] = Math.max(state[other], state[i]);
        map[i] = other;
      }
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
      if (!changed) break;
    }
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
