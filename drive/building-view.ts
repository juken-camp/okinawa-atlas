import * as T from "three";

// A 276 m cell can cover hundreds of buildings even at eye height.
// Keep its single material/draw call, but only submit the portions that
// intersect the eye or directional light. World-space bounds are immutable.
export type Shell = {
  bounds: T.Box3;
  first: number;
  end: number;
  plateau: boolean;
  school: boolean;
};
export function shellRange(
  vertices: number[],
  first: number,
  left: number,
  top: number,
  plateau: boolean,
  school: boolean,
): Shell {
  const bounds = new T.Box3();
  const v = new T.Vector3();
  for (let i = first * 3; i < vertices.length; i += 3)
    bounds.expandByPoint(v.fromArray(vertices, i));
  bounds.translate(v.set(left, 0, top)).expandByScalar(0.001);
  return { first, end: vertices.length / 3, bounds, plateau, school };
}

export function buildingView(mesh: T.Mesh, rows: Shell[]) {
  if (!rows.length) return;
  const g = mesh.geometry;
  const n = g.getAttribute("position").count;
  const indices = n > 65535 ? new Uint32Array(n) : new Uint16Array(n);
  const stream = new T.BufferAttribute(indices, 1).setUsage(T.DynamicDrawUsage);
  const flags = new Uint8Array(rows.length);
  let eye = 0,
    both = 0,
    depth = 0,
    ready = false;
  // Three uploads a geometry only once per frame. Pack it in the order
  // [shadow only][both passes][eye only] and change just the draw range
  // between passes. No copy of the vertices, no missing offscreen casters.
  const colour = () => g.setDrawRange(depth, both + eye);
  mesh.onBeforeShadow = () => g.setDrawRange(0, depth + both);
  mesh.onAfterShadow = colour;
  // Coarse front-to-back order reduces hidden window shading. Reuse the
  // order over a city block rather than sorting every time the eye moves.
  const order = rows.map((_, i) => i);
  const distance = new Float32Array(rows.length);
  let lastX = Infinity,
    lastZ = Infinity;
  mesh.userData.buildingView = (
    frustum: T.Frustum,
    sun?: T.Frustum,
    x = 0,
    z = 0,
  ) => {
    let changed = !ready;
    for (let k = 0; k < rows.length; k++) {
      const b = rows[k].bounds;
      const value = +frustum.intersectsBox(b) + (sun?.intersectsBox(b) ? 2 : 0);
      if (value !== flags[k]) {
        flags[k] = value;
        changed = true;
      }
    }
    const step = 0.29;
    const u = Math.round(x / step) * step,
      v = Math.round(z / step) * step;
    if (rows.length > 6 && (u !== lastX || v !== lastZ)) {
      for (let k = 0; k < rows.length; k++) {
        const { min, max } = rows[k].bounds;
        const dx = Math.max(0, min.x - u, u - max.x);
        const dz = Math.max(0, min.z - v, v - max.z);
        distance[k] = dx * dx + dz * dz;
      }
      order.sort((a, b) => distance[a] - distance[b] || a - b);
      lastX = u;
      lastZ = v;
      changed = true;
    }
    if (!changed) return;
    if (!ready) {
      g.setIndex(stream);
      ready = true;
    }
    let plateau = 0,
      school = 0;
    eye = depth = both = 0;
    for (let k = 0; k < rows.length; k++) {
      const f = flags[k];
      if (!f) continue;
      const row = rows[k],
        length = row.end - row.first;
      if (f === 1) eye += length;
      else if (f === 2) depth += length;
      else both += length;
      if (f & 1) {
        if (row.plateau) plateau++;
        if (row.school) school++;
      }
    }
    let a = 0,
      b = depth,
      c = depth + both;
    for (const k of order) {
      const f = flags[k];
      if (!f) continue;
      const row = rows[k];
      let out = f === 2 ? a : f === 1 ? c : b;
      for (let i = row.first; i < row.end; i++) indices[out++] = i;
      if (f === 2) a = out;
      else if (f === 1) c = out;
      else b = out;
    }
    mesh.userData.plateauCount = plateau;
    mesh.userData.schoolCount = school;
    stream.clearUpdateRanges();
    if (c) {
      stream.addUpdateRange(0, c);
      stream.needsUpdate = true;
    }
    colour();
  };
}
