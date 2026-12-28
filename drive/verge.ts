import * as T from "three";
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
  const g = new T.PlaneGeometry(128, 128, xs.length - 1, zs.length - 1);
  const v = g.getAttribute("position"),
    uv = g.getAttribute("uv");
  for (let j = 0; j < zs.length; j++)
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i],
        z = zs[j],
        k = j * xs.length + i;
      v.setXYZ(k, x, height(left + x, top + z), z);
      uv.setXY(k, x / 128, 1 - z / 128);
    }
  const first = (axis: number[], x: number) => {
    let l = 0,
      h = axis.length;
    while (l < h) {
      const m = (l + h) >> 1;
      if (axis[m] < x) l = m + 1;
      else h = m;
    }
    return l;
  };
  const { at, t, length, deck } = route;
  for (
    let i = Math.max(0, Math.floor(length * t - 410));
    i <= Math.min(length * t + 410, length);
    i += 2
  ) {
    const p = at(i / length),
      x = p.x - left,
      z = p.z - top;
    const y = deck(i / length) - 0.0018;
    const a = first(xs, x - 0.24),
      b = first(zs, z - 0.24);
    for (let j = b; j < zs.length && zs[j] <= z + 0.24; j++)
      for (let k = a; k < xs.length && xs[k] <= x + 0.24; k++) {
        const id = j * xs.length + k,
          old = v.getY(id);
        if (old <= y) continue;
        const d = (xs[k] - x) ** 2 + (zs[j] - z) ** 2;
        v.setY(
          id,
          T.MathUtils.lerp(y, old, T.MathUtils.smoothstep(d, 0.014, 0.0576)),
        );
      }
  }
  g.computeVertexNormals();
  return g;
}

// The same route cut used for the ground grid, evaluated in metres for
// the roots, wall footings and fences placed on top of it.
export function roadGrade(level: number, near: { d: number; y: number }) {
  return Math.min(
    level,
    T.MathUtils.lerp(
      near.y - 0.0018 * 69,
      level,
      T.MathUtils.smoothstep((near.d / 69) ** 2, 0.014, 0.0576),
    ),
  );
}
