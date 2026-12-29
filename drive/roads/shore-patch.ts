import type { PlaneGeometry } from "three";
type Height = (x: number, z: number) => number;
type Point = {
  a: number;
  b: number;
  t: number;
  x: number;
  z: number;
  change: number;
  foot: boolean;
};
// Do not connect a 4 m embankment directly to the first sea vertex.
// Split only straddling faces, preserving each original XZ diagonal.
// Each split edge has the same two vertices in both adjacent faces.
export function refineCoast(
  xs: number[],
  zs: number[],
  left: number,
  top: number,
  mask: Height,
) {
  const n = xs.length,
    total = n * zs.length;
  const deltas = new Float32Array(total);
  let any = false;
  for (let j = 0; j < zs.length; j++)
    for (let i = 0; i < n; i++) {
      const d = mask(left + xs[i], top + zs[j]);
      if (d > 0.025 / 69) any = true;
      deltas[j * n + i] = d;
    }
  if (!any) return;
  const dry = (k: number) => deltas[k] > 0.025 / 69;
  const cache = new Map<number, [number, number]>();
  const points: Point[] = [];
  const blocks = new Map<number, number[]>();
  function crossing(a: number, b: number): [number, number] {
    if (!dry(a)) {
      const [u, v] = crossing(b, a);
      return [v, u];
    }
    const key = a * total + b;
    const measured = cache.get(key);
    if (measured) return measured;
    const x = xs[a % n],
      z = zs[Math.floor(a / n)],
      dx = xs[b % n] - x,
      dz = zs[Math.floor(b / n)] - z;
    const d = 69 * Math.hypot(dx, dz);
    const rise = (t: number) => mask(left + x + t * dx, top + z + t * dz);
    let lo = 0,
      hi = 1;
    for (let k = 0; k < 6; k++) {
      const t = (hi + lo) * 0.5;
      if (rise(t) > 0.025 / 69) lo = t;
      else hi = t;
    }
    // Stay inland of the last supporting DEM sample. On very short
    // sections keep the two additions distinct in float32 tile coordinates.
    const toe = Math.max(0.04, Math.min(0.98, lo - 0.1 / d));
    const shoulder = Math.max(toe * 0.18, toe - 1.15 / d);
    const add = (t: number, level: number) => {
      const k = total + points.length;
      points.push({
        a,
        b,
        t,
        foot: t === toe,
        x: x + t * dx,
        z: z + t * dz,
        change: level - (deltas[a] * (1 - t) + deltas[b] * t),
      });
      return k;
    };
    const pair: [number, number] = [add(shoulder, rise(shoulder)), add(toe, 0)];
    cache.set(key, pair);
    return pair;
  }
  function triangle(out: number[], a: number, b: number, c: number) {
    if (dry(a) === dry(b) && dry(b) === dry(c)) {
      out.push(a, b, c);
      return;
    }
    if (dry(b) !== dry(c)) {
      if (dry(a) === dry(b)) [a, b, c] = [c, a, b];
      else [a, b, c] = [b, c, a];
    }
    const [u, v] = crossing(a, b),
      [r, s] = crossing(a, c);
    out.push(a, u, r, u, v, r, r, v, s, v, b, s, b, c, s);
  }
  let extra = 0;
  for (let k = 0; k < total - n - 1; k++) {
    if (k % n === n - 1) continue;
    if (
      dry(k) === dry(k + 1) &&
      dry(k) === dry(k + n) &&
      dry(k) === dry(k + n + 1)
    )
      continue;
    const ids: number[] = [];
    triangle(ids, k, k + n, k + 1);
    triangle(ids, k + n, k + n + 1, k + 1);
    extra += ids.length - 6;
    blocks.set(k, ids);
  }
  return {
    vertices: points.length,
    extra,
    blocks,
    deltas,
    update(g: PlaneGeometry, first: boolean) {
      const v = g.attributes.position,
        uv = g.attributes.uv;
      let k = total;
      for (const { a, b, x, z, t, change, foot } of points) {
        const l = v.getY(a),
          r = v.getY(b);
        // Follow late cuts to either endpoint. The rise is relative to
        // the original interpolated datum, never a second road profile.
        // At water level the outer vertex has already been cut by
        // shoreTrim. Do not let the raw landward datum pull its toe
        // back up over missing DEM cells. Keep dry ground continuous.
        const y =
          foot && r < 0.15 / 69 && l > r
            ? r
            : Math.max(
                Math.min(l, r),
                Math.min(Math.max(l, r), l + (r - l) * t + change),
              );
        if (first) {
          v.setXYZ(k, x, y, z);
          uv.setXY(k, x / 128, 1 - z / 128);
        } else v.setY(k, y);
        k++;
      }
    },
  };
}
