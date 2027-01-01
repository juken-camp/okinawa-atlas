import * as T from "three";
import { cabinShell } from "./cabin-shell.ts";
import { indexLevel } from "./index-level.ts";
import type { Part } from "./model-parts.ts";

// Work in radii, with the axle at Y=1. The source models have a continuous
// painted side passing right through the two wheels and eleven little
// rectangular mouldings over each wheel. Reuse their batches and the
// original coarse index streams, including the original shadow meshes.
export function wheelPanel(part: Part, radius: number) {
  const geometry = part.mesh.geometry;
  const { position, normal } = geometry.attributes;
  const index = geometry.index!;
  const full = Math.min(geometry.drawRange.count, index.count);
  const matrix = new T.Matrix4()
    .makeScale(1 / radius, 1 / radius, 1 / radius)
    .multiply(part.base);
  const back = matrix.clone().invert();
  const points = Array.from({ length: position.count }, (_, i) =>
    new T.Vector3().fromBufferAttribute(position, i).applyMatrix4(matrix),
  );
  const normals = points.map((_, i) =>
    new T.Vector3().fromBufferAttribute(normal, i).transformDirection(matrix),
  );
  const faces: number[] = [];
  function add(p: T.Vector3, n: T.Vector3) {
    normals.push(n);
    return points.push(p) - 1;
  }
  function visit(fn: (a: number, b: number, c: number) => void) {
    for (let k = 0; k < full; k += 3)
      fn(index.getX(k), index.getX(k + 1), index.getX(k + 2));
  }
  function finishNormals() {
    const n = normals.length;
    const directions = new T.Int8BufferAttribute(n * 3, 3, true);
    for (let i = 0; i < n; i++) {
      const v = normals[i].transformDirection(back);
      directions.setXYZ(i, v.x, v.y, v.z);
    }
    geometry.setAttribute("normal", directions);
  }
  function finish(limit: number) {
    const xyz = new Float32Array(points.length * 3);
    for (let i = 0; i < points.length; i++)
      points[i].applyMatrix4(back).toArray(xyz, 3 * i);
    geometry.setAttribute("position", new T.BufferAttribute(xyz, 3));
    finishNormals();
    const size = faces.length;
    const proxy = index.count - full;
    for (let i = full; i < index.count; i++) faces.push(index.getX(i));
    geometry.setIndex(faces);
    geometry.setDrawRange(0, size);
    if (proxy) part.lod = (mesh) => indexLevel(mesh, size, proxy, limit);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  return { add, visit, finish, finishNormals, points, normals, faces };
}

// Clipping the lower skin inserts points along the long horizontal seam
// between the arches. On the upper skin the same edge used to span the
// whole car. Rasterising the two edges independently left small gaps in
// oblique views. Use the exact same vertices on both sides of the seam.
function stitch(
  { faces, points }: ReturnType<typeof wheelPanel>,
  firstCut: number,
  axles: number[],
) {
  const ends = [...new Set(faces)].filter((i) => i >= firstCut);
  const count = faces.length,
    epsilon = 1e-5;
  for (let t = 0; t < count; t += 3)
    for (let k = 0; k < 3; k++) {
      const a = points[faces[t + k]];
      const b = points[faces[t + ((k + 1) % 3)]];
      const low = Math.min(a.z, b.z),
        high = Math.max(a.z, b.z);
      if (
        low >= axles[0] ||
        high <= axles[1] ||
        a.y < 2 ||
        Math.abs(a.y - b.y) > epsilon ||
        Math.abs(a.x - b.x) > epsilon
      )
        continue;
      const row = ends.filter((i) => {
        const p = points[i];
        return (
          p.z > low + epsilon &&
          p.z < high - epsilon &&
          Math.abs(p.x - a.x) < epsilon &&
          Math.abs(p.y - a.y) < epsilon
        );
      });
      row.sort((u, v) => (points[u].z - points[v].z) * (b.z - a.z));
      const other = faces[t + ((k + 2) % 3)];
      for (const j of row) {
        const i = faces[t + k];
        if (Math.abs(points[i].z - points[j].z) < epsilon) continue;
        faces.push(i, j, other);
        faces[t + k] = j;
      }
    }
}

// Subtract the convex wheel housing from the body and floor. A rolled
// edge covers the cut. Position and normal are both interpolated so the
// reflection on either side of the new edges stays continuous.
function cut(
  panel: ReturnType<typeof wheelPanel>,
  track: number,
  axles: number[],
  lid?: Set<number>,
) {
  const { points, normals, add, visit, faces, finish } = panel;
  const wells = axles.flatMap((z) =>
    [-1, 1].map((side) => {
      const planes = [new T.Vector4(side, 0, 0, 0.79 - track)];
      // Clip horizontal and vertical limits first. That avoids leaving
      // slivers on the long panels between the two wheel openings.
      for (const i of [0, 8, 4, 2, 6, 1, 3, 5, 7]) {
        const angle = (i * Math.PI) / 8,
          c = Math.cos(angle),
          s = Math.sin(angle);
        planes.push(new T.Vector4(0, -s, -c, 1.09 + s + c * z));
      }
      return planes;
    }),
  );
  function clip(poly: number[], hole: number) {
    if (poly.length < 3) return;
    if (hole === wells.length) {
      for (let i = 2; i < poly.length; i++)
        faces.push(poly[0], poly[i - 1], poly[i]);
      return;
    }
    const planes = wells[hole];
    const at = (p: T.Vector4, i: number) =>
      p.x * points[i].x + p.y * points[i].y + p.z * points[i].z + p.w;
    if (planes.some((p) => poly.every((i) => at(p, i) <= 0))) {
      clip(poly, hole + 1);
      return;
    }
    for (const plane of planes) {
      const inside: number[] = [],
        outside: number[] = [];
      let a = poly[poly.length - 1],
        d = at(plane, a);
      for (const b of poly) {
        const e = at(plane, b);
        if (d * e < 0) {
          const t = d / (d - e);
          const k = add(
            points[a].clone().lerp(points[b], t),
            normals[a].clone().lerp(normals[b], t).normalize(),
          );
          inside.push(k);
          outside.push(k);
        }
        if (e >= 0) inside.push(b);
        if (e <= 0) outside.push(b);
        a = b;
        d = e;
      }
      clip(outside, hole + 1);
      if (inside.length < 3) return;
      poly = inside;
    }
  }
  const firstCut = points.length;
  visit((a, b, c) => {
    if (lid?.has(a) && lid.has(b) && lid.has(c)) return;
    clip([a, b, c], 0);
  });
  stitch(panel, firstCut, axles);
  finish(56);
}

export function wheelWells(
  body: Part,
  rubber: Part,
  radius: number,
  track: number,
  axles: number[],
  glass?: Part,
) {
  const trim = wheelPanel(rubber, radius);
  const { points, visit, add, faces, finish } = trim;
  const old = points.map((p) => {
    const dx = Math.abs(p.x) - track;
    return (
      dx > 0.13 &&
      dx < 0.27 &&
      p.y > 0.97 &&
      axles.some((z) => {
        const r = Math.hypot(p.y - 1, p.z - z);
        return r > 1.01 && r < 1.11;
      })
    );
  });
  let bars = 0;
  visit((a, b, c) => {
    if (old[a] && old[b] && old[c]) bars++;
    else faces.push(a, b, c);
  });
  // A revised or unrelated export must keep its own body and trim.
  if (bars !== 4 * 11 * 12) return false;
  const panel = wheelPanel(body, radius);
  const colours = new Array(points.length * 3).fill(32);
  const lid =
    glass && cabinShell(panel, trim, colours, glass, radius, axles[0]);
  cut(panel, track, axles, lid);
  for (const z of axles)
    for (const side of [-1, 1]) {
      const vertex = (
        x: number,
        y: number,
        dz: number,
        nx: number,
        ny: number,
        nz: number,
        c: number,
      ) => {
        colours.push(c, c, c);
        return add(
          new T.Vector3(side * (track + x), y, z + dz),
          new T.Vector3(side * nx, ny, nz).normalize(),
        );
      };
      const face = (a: number, b: number, c: number) =>
        side > 0 ? faces.push(a, b, c) : faces.push(a, c, b);
      // A flared shoulder, a narrow rolled lip and a deep, dark return.
      // The lining extends behind the tyre throughout its steering range.
      const centre = vertex(-0.78, 1, 0, 1, 0, 0, 4);
      const count = 15;
      for (let i = -1; i <= count + 1; i++) {
        const t = (T.MathUtils.clamp(i, 0, count) * Math.PI) / count;
        const s = Math.sin(t),
          c = Math.cos(t);
        const drop = i < 0 || i > count ? 0.34 : 0;
        // Shape the upper return around the tread. At its crown this
        // also keeps the lower edge of the taxi stripe behind the lip.
        const lining = 1.064 - 0.024 * s ** 4;
        const rings = [
          [0.06, 1.23, 0.8, 0.6, 55],
          [0.29, 1.105, 1, 0.09, 156],
          [0.254, lining, 0.24, -0.97, 25],
          [-0.78, lining, 0, -1, 5],
        ];
        for (let j = 0; j < rings.length; j++) {
          const [x, r, nx, nr, light] = rings[j];
          const k = vertex(
            x - drop * 0.23,
            1 + r * s - drop,
            r * c,
            nx,
            s * nr,
            c * nr,
            light,
          );
          if (i < 0) continue;
          const a = k - rings.length;
          if (j) {
            face(a - 1, k, k - 1);
            face(a - 1, a, k);
          }
          if (j === rings.length - 1) face(centre, k, a);
        }
      }
    }
  const m = rubber.mesh.material.clone();
  m.color.multiplyScalar(255 / 32);
  m.vertexColors = true;
  rubber.mesh.material = m;
  rubber.mesh.geometry.setAttribute(
    "color",
    new T.Uint8BufferAttribute(colours, 3, true),
  );
  finish(30);
  return true;
}
