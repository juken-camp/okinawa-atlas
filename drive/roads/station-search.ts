type Point = { x: number; z: number };
type Hit = { index: number; mix: number; dist: number };
const step = 5,
  radius = 0.34;

// Only the local station window is indexed. Bin short runs of consecutive
// chords as a unit, then skip whole boxes whose closest point cannot win.
// Query order may tighten the bound but must never affect which chord wins.
export function stationSearch(samples: readonly Point[]) {
  // The surrounding Station records also acquire optional markings,
  // walls and crossings. Read coordinates once, in double precision.
  // Updating a field on a station cannot invalidate the search loop.
  const points = new Float64Array(2 * samples.length);
  for (let i = 0; i < samples.length; i++) {
    points[2 * i] = samples[i].x;
    points[2 * i + 1] = samples[i].z;
  }
  const end = Math.max(0, samples.length - 1);
  // A short approach fits in at most three boxes. Test them directly
  // rather than replicating each into every neighbouring grid square.
  const local: number[] | undefined = end <= step * 3 ? [] : undefined;
  const grid = new Map<number, number[]>();
  const bounds = new Float64Array(4 * Math.ceil(end / step));
  for (let i = 0; i < end; i += step) {
    let x0 = points[2 * i],
      x1 = x0,
      z0 = points[2 * i + 1],
      z1 = z0;
    for (let j = i + 1; j <= Math.min(i + step, end); j++) {
      const x = points[2 * j],
        z = points[2 * j + 1];
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    const k = (i / step) * 4;
    bounds[k] = x0;
    bounds[k + 1] = x1;
    bounds[k + 2] = z0;
    bounds[k + 3] = z1;
    if (local) {
      local.push(i);
      continue;
    }
    const right = Math.floor((x1 + radius) * 2),
      bottom = Math.floor((z1 + radius) * 2);
    for (let x = Math.floor((x0 - radius) * 2); x <= right; x++)
      for (let z = Math.floor((z0 - radius) * 2); z <= bottom; z++) {
        const id = x * 65536 + z;
        let group = grid.get(id);
        if (!group) grid.set(id, (group = []));
        group.push(i);
      }
  }
  let recent = 0;
  const search = (x: number, z: number, out: Hit) => {
    const group =
      local ?? grid.get(Math.floor(x * 2) * 65536 + Math.floor(z * 2));
    if (!group?.length) return false;
    let index = -1,
      mix = 0,
      dist = radius ** 2;
    // An endpoint is on the polyline. Its distance is an upper bound, not
    // a candidate: retain the previous strict radius and first tie winner.
    let limit = Math.min(
      dist,
      (points[recent * 2] - x) ** 2 + (points[recent * 2 + 1] - z) ** 2,
    );
    for (const first of group) {
      const k = (first / step) * 4;
      const dx = Math.max(0, bounds[k] - x, x - bounds[k + 1]);
      const dz = Math.max(0, bounds[k + 2] - z, z - bounds[k + 3]);
      // Roundoff at a box edge should lead to an extra test, never a skip.
      if (dx * dx + dz * dz > limit + 1e-10) continue;
      for (let i = first, last = Math.min(end, first + step); i < last; i++) {
        const ax = points[2 * i],
          az = points[2 * i + 1];
        const dx = points[2 * i + 2] - ax,
          dz = points[2 * i + 3] - az;
        const u = x - ax,
          v = z - az;
        const f = Math.max(
          0,
          Math.min(1, (u * dx + v * dz) / (dx * dx + dz * dz || 1)),
        );
        const d = (u - f * dx) ** 2 + (v - f * dz) ** 2;
        if (d < dist) {
          dist = d;
          index = i;
          mix = f;
          limit = Math.min(limit, d);
        }
      }
    }
    if (index < 0) return false;
    recent = mix < 0.5 ? index : index + 1;
    out.index = index;
    out.mix = mix;
    out.dist = dist;
    return true;
  };
  if (!local?.length) return search;
  // Very short trips still include an entire neighbourhood of side roads.
  // Reject its distant corners before inspecting the nearby groups.
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  for (let k = 0; k < bounds.length; k += 4) {
    left = Math.min(left, bounds[k] - radius);
    right = Math.max(right, bounds[k + 1] + radius);
    top = Math.min(top, bounds[k + 2] - radius);
    bottom = Math.max(bottom, bounds[k + 3] + radius);
  }
  return (x: number, z: number, out: Hit) =>
    x >= left && x <= right && z >= top && z <= bottom && search(x, z, out);
}
