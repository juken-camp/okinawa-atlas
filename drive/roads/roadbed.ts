import type { BufferGeometry } from "three";
import type { Station } from "./openings.ts";
import { distanceSquared, type Link } from "./network.ts";

// Height from the two triangles actually presented to WebGL. At a sharp
// bend the cut across the ribbon is not perpendicular to the line joining
// the two centres, and projecting onto that line gives the wrong station.
// Both vertices of the same cross section always share a height.
export function roadbed(geo: BufferGeometry, samples: Station[]) {
  const p = geo.attributes.position;
  function triangle(k: number, sign: number, x: number, z: number) {
    const ax = p.getX(k),
      az = p.getZ(k);
    const dx = p.getX(k + sign) - ax,
      dz = p.getZ(k + sign) - az;
    const u = p.getX(k + 2 * sign) - ax,
      v = p.getZ(k + 2 * sign) - az;
    const det = dx * v - dz * u;
    if (Math.abs(det) < 1e-11) return;
    const a = ((x - ax) * v - (z - az) * u) / det;
    if (a < -1e-5 || a > 1.00001) return;
    const b = (dx * (z - az) - dz * (x - ax)) / det;
    if (b < -1e-5 || a + b > 1.00001) return;
    return p.getY(k) + (p.getY(k + 2 * sign) - p.getY(k)) * b;
  }
  function level(i: number, x: number, z: number) {
    if (i < 0 || i + 1 >= samples.length) return;
    const k = samples[i].index * 2;
    return triangle(k, 1, x, z) ?? triangle(k + 3, -1, x, z);
  }
  return (i: number, x: number, z: number) => {
    // Start at the closest segment, not the highest crossing elsewhere
    // along the route. Search both ways over the width of a half section.
    const a = Math.fround(x),
      b = Math.fround(z);
    let h = level(i, a, b);
    for (let j = 1; j <= 6 && h === undefined; j++)
      h = level(i - j, a, b) ?? level(i + j, a, b);
    return h;
  };
}

// Limit extra samples to road edges crossing a change of gradient or a
// turn on a slope, or a wide sidewalk at a junction on sloping terrain.
// Only actual midpoint/quarter-point errors produce additional geometry.
export function uneven(geo: BufferGeometry, samples: Station[]) {
  const p = geo.attributes.position;
  const cells = new Map<number, Station[]>();
  const key = (x: number, z: number) =>
    Math.floor(x * 5) * 65536 + Math.floor(z * 5);
  for (let i = 1; i + 1 < samples.length; i++) {
    const q = samples[i],
      k = 2 * q.index;
    if ((q.link?.kind ?? 0) > 10 || q.span) continue;
    const d = (p.getY(k) - p.getY(k - 2)) * 69,
      e = (p.getY(k + 2) - p.getY(k)) * 69;
    const turn = Math.abs(
      samples[i - 1].nx * samples[i + 1].nz -
        samples[i - 1].nz * samples[i + 1].nx,
    );
    if (
      Math.max(q.left * q.vergeL, q.right * q.vergeR) < 1.5 &&
      Math.abs(e - d) < 0.0035 &&
      Math.max(Math.abs(e), Math.abs(d)) * turn < 0.0018
    )
      continue;
    const id = key(q.x, q.z);
    for (let j = -1; j <= 1; j++)
      for (let l = -1; l <= 1; l++) {
        const a = id + j * 65536 + l;
        if (!cells.has(a)) cells.set(a, []);
        cells.get(a)!.push(q);
      }
  }
  return (e: Link) => {
    if (e.structure || !cells.size) return false;
    const margin = 5.6 + e.width * 0.5;
    for (let i = 0; i < e.metres; i += 7.2) {
      const d = Math.min(i + 3.6, e.metres);
      const list = cells.get(
        key(e.a.x + (e.dx * d) / 69, e.a.z + (e.dz * d) / 69),
      );
      if (list?.some((q) => distanceSquared(q.x, q.z, e) < margin * margin))
        return true;
    }
    return false;
  };
}

type Buffers = {
  vertices: number[];
  strips: number[];
  paint: number[];
  crosses: number[];
  idx: number[];
  state?: number[];
};
type Project = (
  x: number,
  z: number,
  e: Link,
) => { y: number; gap: number; pin?: number };
// Refine both triangles together. Splitting the same edge from either side
// must give the same result. Keep the original triangle's last vertex or
// one of its new midpoints last, so flat paint attributes never leak
// backwards or forwards into another interval of road.
export function fittedPair(
  e: Link,
  start: number,
  end: number,
  project: Project,
  { vertices, strips, paint, crosses, idx, state }: Buffers,
) {
  const ids = new Map<number, number>();
  function half(a: number, b: number) {
    const key = Math.min(a, b) * 2 ** 26 + Math.max(a, b);
    const found = ids.get(key);
    if (found !== undefined) return found;
    const k = a * 3,
      l = b * 3;
    const dx = vertices[k] - vertices[l],
      dz = vertices[k + 2] - vertices[l + 2];
    const d2 = (dx * dx + dz * dz) * 69 * 69;
    if (d2 < 0.4 ** 2) return -1;
    const x = (vertices[k] + vertices[l]) * 0.5,
      z = (vertices[k + 2] + vertices[l + 2]) * 0.5;
    const { y, gap, pin } = project(x, z, e);
    const error = Math.abs(y - (vertices[k + 1] + vertices[l + 1]) * 0.5) * 69;
    let id = -1;
    // On the inside of a bend the peak error may fall far from the
    // centre. Probe the quarter points before adding any triangles.
    const exceeds = () => {
      for (let j = -0.25; j <= 0.25; j += 0.5) {
        const h = project(x + dx * j, z + dz * j, e).y;
        const linear =
          vertices[k + 1] * (0.5 + j) + vertices[l + 1] * (0.5 - j);
        if (Math.abs(h - linear) * 69 > 0.011) return true;
      }
      return false;
    };
    // Across a mouth, a long diagonal may leave the main road before
    // reaching its midpoint. Test the interpolated ends as well.
    const across =
      d2 > 2.7 ** 2 && Math.min(strips[4 * a + 3], strips[4 * b + 3]) < 1.1;
    if (
      (gap < 1.35 || across) &&
      (error > 0.011 || (d2 > 1.35 ** 2 && exceeds()))
    ) {
      id = vertices.length / 3;
      vertices.push(x, y, z);
      state?.push(pin ?? 0);
      for (let j = 0; j < 4; j++) {
        strips.push(0.5 * (strips[4 * a + j] + strips[4 * b + j]));
        paint.push(paint[4 * end + j]);
        crosses.push(crosses[4 * end + j]);
      }
    }
    ids.set(key, id);
    return id;
  }
  function one(a: number, b: number, c: number, u: number, n: number) {
    draw(c, a, u, n);
    draw(b, c, u, n);
  }
  function two(
    a: number,
    b: number,
    c: number,
    u: number,
    v: number,
    n: number,
  ) {
    draw(u, b, v, n);
    draw(c, a, u, n);
    draw(c, u, v, n);
  }
  function draw(a: number, b: number, c: number, n: number) {
    if (!n) {
      idx.push(a, b, c);
      return;
    }
    const u = half(a, b),
      v = half(b, c),
      w = half(c, a);
    n--;
    if (u >= 0 && v >= 0 && w >= 0) {
      draw(a, u, w, n);
      draw(b, v, u, n);
      draw(c, w, v, n);
      draw(u, v, w, n);
    } else if (u >= 0 && v >= 0) two(a, b, c, u, v, n);
    else if (v >= 0 && w >= 0) two(b, c, a, v, w, n);
    else if (w >= 0 && u >= 0) two(c, a, b, w, u, n);
    else if (u >= 0) one(a, b, c, u, n);
    else if (v >= 0) one(b, c, a, v, n);
    else if (w >= 0) one(c, a, b, w, n);
    else idx.push(a, b, c);
  }
  draw(start, start + 1, end, 4);
  draw(end, start + 1, end + 1, 4);
}
