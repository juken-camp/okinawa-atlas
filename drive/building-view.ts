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
  regional: boolean;
  roofFlags: number;
  galleries: number;
  lobby: boolean;
  trim: number[];
  detailCount: number;
};
export function shellRange(
  vertices: number[],
  first: number,
  left: number,
  top: number,
  plateau: boolean,
  school: boolean,
  trim: number[] = [],
  regional = false,
  roofFlags = 0,
  galleries = 0,
  lobby = false,
): Shell {
  const bounds = new T.Box3();
  const v = new T.Vector3();
  for (let i = first * 3; i < vertices.length; i += 3)
    bounds.expandByPoint(v.fromArray(vertices, i));
  bounds.translate(v.set(left, 0, top)).expandByScalar(0.001);
  let detailCount = 0;
  for (let k = 0; k < trim.length; k += 2) detailCount += trim[k + 1] - trim[k];
  return {
    first,
    end: vertices.length / 3,
    bounds,
    plateau,
    school,
    regional,
    roofFlags,
    galleries,
    lobby,
    trim,
    detailCount,
  };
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
    focal = Infinity,
  ) => {
    // Keep the roof and the complete surveyed footprint at every range.
    // The extra 13–28 cm column or sill is below one pixel at this depth.
    // Never switch in the local moving shadow footprint.
    const cutoff = Math.max(112, 0.245 * focal) / 69;
    let changed = !ready;
    for (let k = 0; k < rows.length; k++) {
      const b = rows[k].bounds;
      let value = +frustum.intersectsBox(b) + (sun?.intersectsBox(b) ? 2 : 0);
      if (value && rows[k].detailCount) {
        const dx = Math.max(0, b.min.x - x, x - b.max.x);
        const dz = Math.max(0, b.min.z - z, z - b.max.z);
        const range = cutoff * (flags[k] & 4 ? 1 : 1.1);
        if (dx * dx + dz * dz > range * range) value |= 4;
      }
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
    let lobbies = 0, galleries = 0,
      plateau = 0,
      school = 0,
      regional = 0,
      photo = 0,
      mapped = 0,
      estimated = 0;
    let shelters = 0, openPlateau=0;
    let works = 0,
      films = 0,
      vessels = 0,
      striped = 0,
      inferred = 0;
    eye = depth = both = 0;
    for (let k = 0; k < rows.length; k++) {
      const f = flags[k] & 3;
      if (!f) continue;
      const row = rows[k],
        length = row.end - row.first - (flags[k] & 4 ? row.detailCount : 0);
      if (f === 1) eye += length;
      else if (f === 2) depth += length;
      else both += length;
      if (f & 1) {
        if (!(flags[k] & 4)) galleries += row.galleries;
        if (row.lobby) lobbies++;
        if (row.plateau) plateau++;
        if (row.school) school++;
        if (row.regional) regional++;
        if (row.roofFlags & 1) photo++;
        if (row.roofFlags & 2) mapped++;
        if (row.roofFlags & 4) estimated++;
        if (row.roofFlags & 8) works++;
        if (row.roofFlags & 16) films++;
        if (row.roofFlags & 32) vessels++;
        if (row.roofFlags & 64) striped++;
        if (row.roofFlags & 128) inferred++;
        if (row.roofFlags & 256) {
          shelters++;
          if (row.plateau) openPlateau++;
        }
      }
    }
    let a = 0,
      b = depth,
      c = depth + both;
    for (const k of order) {
      const f = flags[k] & 3;
      if (!f) continue;
      const row = rows[k];
      let out = f === 2 ? a : f === 1 ? c : b;
      let start = row.first;
      if (flags[k] & 4) {
        for (let i = 0; i < row.trim.length; i += 2) {
          for (; start < row.trim[i]; start++) indices[out++] = start;
          start = row.trim[i + 1];
        }
      }
      for (; start < row.end; start++) indices[out++] = start;
      if (f === 2) a = out;
      else if (f === 1) c = out;
      else b = out;
    }
    mesh.userData.galleryStoreys = galleries;
    mesh.userData.lobbies = lobbies;
    mesh.userData.plateauCount = plateau;
    mesh.userData.openRoofs = shelters;
    mesh.userData.openPlateau = openPlateau;
    mesh.userData.schoolCount = school;
    mesh.userData.regionalCount = regional;
    mesh.userData.roofPhoto = photo;
    mesh.userData.roofMapped = mapped;
    mesh.userData.roofEstimated = estimated;
    mesh.userData.structures = works;
    mesh.userData.greenhouses = films;
    mesh.userData.tanks = vessels;
    mesh.userData.bayPhotos = striped;
    mesh.userData.inferredStructures = inferred;
    stream.clearUpdateRanges();
    if (c) {
      stream.addUpdateRange(0, c);
      stream.needsUpdate = true;
    }
    colour();
  };
}
