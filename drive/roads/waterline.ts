import type { PlaneGeometry } from "three";
import { shoreToe, type tide } from "./tide.ts";
type Point = { x: number; z: number; dry: number; wet: number; t: number };

// A coastline often runs between the vertices of a single 3.45 m
// triangle. A blue hillside can survive even if every wet vertex is
// exactly at sea level. Cut each crossing edge once and reuse the same
// toe in both triangles. Never move an original vertex on either bank.
export function waterline(
  xs: number[],
  zs: number[],
  left: number,
  top: number,
  cx: number,
  cz: number,
  coast: ReturnType<typeof tide>,
) {
  const n = xs.length,
    total = n * zs.length;
  const blocks = new Map<number, number[]>();
  const points: Point[] = [];
  const cache = new Map<number, number>();
  // Only the central rectangle has 3.45 m edges in both directions.
  // Include its ring of long, thin neighbours: a short vertical edge on
  // the boundary needs the same split from *both* cells.
  const cells = new Set<number>();
  const d = new Float32Array(total).fill(NaN);
  function lower(axis: number[], x: number) {
    let lo = 0,
      hi = axis.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (axis[m] < x) lo = m + 1;
      else hi = m;
    }
    return lo;
  }
  // On a fine edge both endpoints are <= sqrt(2)*.05 units from
  // a crossing. The nearest shore sample adds at most 1/80 unit.
  function visit(x: number, z: number) {
    const a = lower(xs, x - 0.084),
      b = lower(zs, z - 0.084);
    for (let j = b; j < zs.length && zs[j] <= z + 0.084; j++)
      for (let i = a; i < n && xs[i] <= x + 0.084; i++) {
        const k = j * n + i;
        if (!Number.isNaN(d[k])) continue;
        const value = coast.signed(left + xs[i], top + zs[j]);
        d[k] = Math.abs(value) > 5.1 ? Infinity : value;
        if (value <= 0 || value > 5.1) continue;
        if (j > 0 && i > 0) cells.add(k - n - 1);
        if (j > 0 && i + 1 < n) cells.add(k - n);
        if (j + 1 < zs.length && i > 0) cells.add(k - 1);
        if (j + 1 < zs.length && i + 1 < n) cells.add(k);
      }
  }
  for (let i = cx - 6; i <= cx + 6; i++)
    for (let j = cz - 6; j <= cz + 6; j++) {
      const id = i * 65536 + j;
      const lines = coast.edges.get(id);
      if (!lines) continue;
      for (const e of lines) {
        const n = Math.ceil(40 * Math.sqrt(e.len));
        for (let k = 0; k <= n; k++)
          visit(e.x - left + (e.u * k) / n, e.z - top + (e.v * k) / n);
      }
    }
  if (!cells.size) return;
  function crossing(a: number, b: number) {
    if (!Number.isFinite(d[a]) || !Number.isFinite(d[b])) return -1;
    if (!((d[a] <= 0 && d[b] > 0) || (d[b] <= 0 && d[a] > 0))) return -1;
    const dry = d[a] > 0 ? b : a,
      wet = dry === a ? b : a;
    const key = dry * total + wet;
    const prev = cache.get(key);
    if (prev !== undefined) return prev;
    const x = xs[dry % n],
      z = zs[Math.floor(dry / n)];
    const u = xs[wet % n] - x,
      v = zs[Math.floor(wet / n)] - z;
    // Do not split distant cells. A shared fine edge can touch a
    // coarser triangle, which must use the same extra vertex.
    if (u * u + v * v > 0.0051) return -1;
    const t = Math.max(
      0.04,
      Math.min(0.96, (-d[dry] - shoreToe) / (d[wet] - d[dry])),
    );
    const k = total + points.length;
    points.push({ dry, wet, t, x: x + t * u, z: z + t * v });
    cache.set(key, k);
    return k;
  }
  function triangle(out: number[], a: number, b: number, c: number) {
    const ab = crossing(a, b),
      bc = crossing(b, c),
      ca = crossing(c, a);
    if (ab >= 0 && ca >= 0) out.push(a, ab, ca, ab, b, c, ab, c, ca);
    else if (ab >= 0 && bc >= 0) out.push(b, bc, ab, bc, c, a, bc, a, ab);
    else if (ca >= 0 && bc >= 0) out.push(c, ca, bc, ca, a, b, ca, b, bc);
    else if (ab >= 0) out.push(a, ab, c, ab, b, c);
    else if (bc >= 0) out.push(b, bc, a, bc, c, a);
    else if (ca >= 0) out.push(c, ca, b, ca, a, b);
    else out.push(a, b, c);
  }
  let extra = 0;
  for (const k of cells) {
    const indices: number[] = [];
    triangle(indices, k, k + n, k + 1);
    triangle(indices, k + n, k + n + 1, k + 1);
    if (indices.length === 6) continue;
    extra += indices.length - 6;
    blocks.set(k, indices);
  }
  if (!extra) return;
  return {
    vertices: points.length,
    extra,
    blocks,
    update(g: PlaneGeometry, first: boolean) {
      const v = g.attributes.position,
        uv = g.attributes.uv;
      let k = total;
      for (const { x, z, dry, wet, t } of points) {
        const a = v.getY(dry),
          b = v.getY(wet);
        // Only lower a corner that really did reach water. A retained
        // quay, ramp or pier can still own either end after a late cut.
        const y = b * 69 < 0.18 && a > b ? b : a + t * (b - a);
        if (first) {
          v.setXYZ(k, x, y, z);
          uv.setXY(k, x / 128, 1 - z / 128);
        } else v.setY(k, y);
        k++;
      }
    },
  };
}
