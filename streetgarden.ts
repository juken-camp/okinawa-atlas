import * as T from "three";
import { Batch } from "./palm";
type Point = [number, number, number];

// A single shared planting bed. Individual folded leaves catch the sun on
// one side and shade on the other. Both species and planting are decorative.
export function planter(group: T.Group) {
  const bed = new Batch();
  const greens = [
    0x465921, 0x59772d, 0x7f9f2b, 0x496019, 0x8fab31, 0x294421, 0x73942c,
  ];
  for (let i = 0; i < 22; i++) {
    const t = i * 2.4;
    const x = 0.45 * Math.cos(t),
      z = 0.53 * Math.sin(t);
    const h = 0.33 + 0.106 * Math.cos(3.71 * i);
    for (let j = 0; j < 10; j++) {
      const a = 2.4 * j + t,
        c = Math.cos(a),
        s = Math.sin(a);
      const base: Point = [x, 0.12, z];
      const point = (u: number, b: number, height: number): Point => [
        x + c * u - s * b,
        0.18 + height,
        z + s * u + c * b,
      ];
      const left = point(0.105, -0.045, h * 0.71),
        right = point(0.105, 0.045, h * 0.73),
        mid = point(0.1, 0, h * 0.64);
      const tip = point(
        0.19 + 0.07 * Math.cos(j * 3),
        0,
        h * (0.66 + j * 0.046),
      );
      const g = greens[(i + j * 3) % greens.length];
      bed.tri(base, left, mid, 0x2e4213);
      bed.tri(mid, right, base, 0x426014);
      bed.tri(left, tip, mid, g);
      bed.tri(mid, tip, right, greens[(i + j * 3 + 2) % greens.length]);
    }
    if (i % 4 !== 0) continue;
    for (let j = 0; j < 5; j++) {
      const p = (u: number, a: number, b: number): Point => [
        x + u * Math.cos(a),
        h + 0.19 + b,
        z + u * Math.sin(a),
      ];
      const a = j * Math.PI * 0.4;
      bed.quad(
        p(0, 0, -0.048),
        p(0.058, a - 0.79, 0),
        p(0.076, a, 0.013),
        p(0.058, a + 0.79, 0),
        j % 2 ? 0xe22215 : 0xf43912,
      );
    }
  }
  const m = new T.MeshStandardMaterial({
    roughness: 0.76,
    side: T.DoubleSide,
    vertexColors: true,
  });
  const sample = bed.mesh(m, new T.Group())!;
  const plants = new T.InstancedMesh(sample.geometry, m, 128);
  plants.receiveShadow = true;
  plants.frustumCulled = false;
  group.add(plants);
  return plants;
}

// Recessed grooves and cast iron ribs. Geometry aligned with the road grade.
export function covers(
  group: T.Group,
  axis: (s: number) => number,
  profile: (s: number) => number,
  clear: (s: number, d: number) => boolean,
) {
  const parts = new Batch();
  for (let i = 0; i < 38; i++) {
    const s = 19 * i + 13 * Math.sin(i * 3.22);
    if (!clear(s, 3)) continue;
    const x = (i % 2 ? -1 : 1) * (0.65 + 0.32 * Math.sin(i * 423));
    const point = (a: number, r: number, y: number): Point => {
      const t = s + r * Math.sin(a);
      return [axis(t) + x + Math.cos(a) * r, profile(t) + y, -t];
    };
    for (let j = 0; j < 48; j++) {
      const a = (j * Math.PI) / 24,
        b = a + Math.PI / 24;
      parts.tri(
        point(0, 0, 0.012),
        point(a, 0.325, 0.012),
        point(b, 0.325, 0.012),
        0x403b3a,
      );
      for (const [r, w, y, col] of [
        [0.32, 0.042, 0.013, 0x201e1c],
        [0.3, 0.018, 0.016, 0x70655b],
        [0.27, 0.015, 0.017, 0x292727],
        [0.079, 0.012, 0.017, 0x83746a],
      ]) {
        parts.quad(
          point(a, r, y),
          point(a, r + w, y),
          point(b, r + w, y),
          point(b, r, y),
          col,
        );
      }
      if (j % 2) continue;
      for (let k = 0; k < 3; k++) {
        const r = 0.098 + k * 0.057,
          t = a + k * 0.13;
        parts.quad(
          point(t, r, 0.018),
          point(t, r + 0.037, 0.018),
          point(t + 0.148, r + 0.037, 0.018),
          point(t + 0.148, r, 0.018),
          0x635e59,
        );
      }
    }
  }
  parts.mesh(
    new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.58,
      metalness: 0.39,
      side: T.DoubleSide,
    }),
    group,
    false,
  );
}
