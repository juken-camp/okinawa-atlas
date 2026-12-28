import * as T from "three";
type Deck = (t: number) => number;
const dependents = new WeakMap<Deck, Set<() => void>>();

// Heights can arrive after a tile was built, even while the player is
// paused. Keep only the points in the cut, not a second terrain grid.
function retain(g: T.PlaneGeometry, deck: Deck, list: number[]) {
  if (!list.length) return;
  const points = Float32Array.from(list);
  const refresh = () => {
    const v = g.getAttribute("position");
    for (let i = 0; i < points.length; i += 4) {
      const k = points[i],
        ground = points[i + 1],
        d = points[i + 2];
      v.setY(k, cut(ground, deck(points[i + 3]), d));
    }
    v.needsUpdate = true;
    g.computeVertexNormals();
    g.boundingBox = null;
    g.boundingSphere = null;
  };
  const active = dependents.get(deck) ?? new Set<() => void>();
  active.add(refresh);
  dependents.set(deck, active);
  function release() {
    active.delete(refresh);
    g.removeEventListener("dispose", release);
  }
  g.addEventListener("dispose", release);
}

export function recut(deck: Deck) {
  for (const refresh of dependents.get(deck) ?? []) refresh();
}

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
  // Select the closest point first. Repeatedly taking a lower height from
  // *every* sample in a 16 m radius used to dig a trench uphill. Project
  // onto a segment so the crossfall does not change in two-metre steps.
  const distance = new Float32Array(v.count).fill(Infinity);
  const level = new Float32Array(v.count),
    fraction = level.slice();
  const start = Math.max(0, 2 * Math.floor((length * t - 480) / 2));
  const end = Math.min(length, 2 * Math.ceil((length * t + 630) / 2));
  const radius = 0.24;
  let p = at(start / length),
    y = deck(start / length);
  for (let m = start; m < end; m += 2) {
    const f = Math.min(end, m + 2) / length;
    const q = at(f),
      h = deck(f);
    const x = p.x - left,
      z = p.z - top,
      dx = q.x - p.x,
      dz = q.z - p.z;
    const len2 = dx * dx + dz * dz || 1;
    const a = first(xs, x + Math.min(0, dx) - radius);
    const b = first(zs, z + Math.min(0, dz) - radius);
    const lastX = x + Math.max(0, dx) + radius;
    const lastZ = z + Math.max(0, dz) + radius;
    for (let j = b; j < zs.length && zs[j] <= lastZ; j++)
      for (let k = a; k < xs.length && xs[k] <= lastX; k++) {
        const u = xs[k] - x,
          w = zs[j] - z;
        const s = T.MathUtils.clamp((u * dx + w * dz) / len2, 0, 1);
        const d = (u - s * dx) ** 2 + (w - s * dz) ** 2;
        const id = j * xs.length + k;
        if (d >= radius * radius || d >= distance[id]) continue;
        distance[id] = d;
        level[id] = T.MathUtils.lerp(y, h, s);
        fraction[id] = T.MathUtils.lerp(m / length, f, s);
      }
    p = q;
    y = h;
  }
  const samples: number[] = [];
  for (let i = 0; i < v.count; i++) {
    if (!Number.isFinite(distance[i])) continue;
    samples.push(i, v.getY(i), distance[i], fraction[i]);
    v.setY(i, cut(v.getY(i), level[i], distance[i]));
  }
  g.computeVertexNormals();
  retain(g, deck, samples);
  return g;
}

function cut(ground: number, deck: number, d2: number) {
  // Do not raise valleys or water to the height of a bridge. Cover the
  // full 8.4 m half span plus interpolation between nearby grid vertices.
  return Math.min(
    ground,
    T.MathUtils.lerp(
      deck - 0.0018,
      ground,
      T.MathUtils.smoothstep(d2, 0.0225, 0.0576),
    ),
  );
}

// The same cut for roots, wall footings and fences, in scene metres.
export function roadGrade(level: number, near: { d: number; y: number }) {
  return cut(level / 69, near.y / 69, (near.d / 69) ** 2) * 69;
}
