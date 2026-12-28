import * as T from "three";

type V = [number, number, number];
const tau = Math.PI * 2;
const { sin, cos } = Math;

// Strip of pinnate fronds around a shared crown. Species, leaflet count,
// age and curl are for illustration. A single geometry supplies eye and
// depth passes. No camera-facing planes, no cutout texture at the skyline.
export function palmGeometry(random: () => number) {
  const g = new T.BufferGeometry();
  const points: number[] = [],
    uv: number[] = [],
    rgb: number[] = [],
    full: number[] = [],
    small: number[] = [];
  const temp = new T.Color(),
    faded = new T.Color(0xb5a557);
  const vertex = (p: V, u: number, v: number, c: T.Color, shade = 1) => {
    const i = points.length / 3;
    points.push(...p);
    uv.push(u, v);
    rgb.push(c.r * shade, c.g * shade, c.b * shade);
    return i;
  };
  function strip(a: number, b: number) {
    full.push(a, a + 1, b, b, a + 1, b + 1);
    small.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const shaft = (h: number): V => [0.14 * sin(0.6 * h), h, 0.037 * h];
  const sides = 14,
    rings = 18,
    top = 5.18;
  for (let i = 0; i <= rings; i++) {
    const h = i === 0 ? -0.16 : (top * (i - 1)) / (rings - 1);
    const axis = shaft(h);
    const r =
      0.154 -
      0.0062 * h +
      0.106 * Math.exp(-3.8 * Math.max(0, h)) +
      0.066 * T.MathUtils.smoothstep(h, top - 0.75, top);
    temp.setHex(i <= 2 ? 0x938879 : i >= rings - 1 ? 0xc5b083 : 0xdfd4be);
    for (let j = 0; j <= sides; j++) {
      const a = (tau * j) / sides,
        R = r * (1 + 0.026 * cos(4 * a + 1.63 * h));
      const pos = vertex(
        [axis[0] + R * cos(a), h, axis[2] + R * sin(a)],
        j / sides,
        0.19 + h * 0.53,
        temp,
        1 - 0.065 * cos(a * 3),
      );
      if (i && j) {
        const q = pos - sides - 2;
        full.push(q, pos - 1, q + 1, pos - 1, pos, q + 1);
        small.push(q, pos - 1, q + 1, pos - 1, pos, q + 1);
      }
    }
  }
  const barkVertices = points.length / 3;
  const fronds = 22;
  for (let j = 0; j < fronds; j++) {
    const a = j * 2.39996 + 0.26 * random(),
      C = cos(a),
      S = sin(a);
    const age = (j + 0.16 * random()) / fronds;
    const root = shaft(top - 0.34 + 0.28 * age);
    // Trim the oldest, drooping fronds and leave open space under a
    // street tree. Preserve the arc instead of clipping tips on a plane.
    const uncut = T.MathUtils.smoothstep(age, 0, 0.33);
    const length =
      (2.34 + 1.29 * sin(age * Math.PI) + 0.31 * random()) *
      (0.56 + 0.44 * uncut);
    const elevation =
      -0.16 + 1.84 * Math.pow(age, 0.62) + 0.24 * (random() - 0.45);
    const curl =
      1.24 + 0.49 * sin(Math.PI * age) - 0.7 * age * age + 0.24 * random();
    const sweep = (random() - 0.5) * 0.74;
    const dry = j < 3;
    const seasonal = random();
    const light = new T.Color(
      dry ? 0x8f7246 : age < 0.28 ? 0x455f28 : 0x456b22,
    ).lerp(
      new T.Color(dry ? 0xb49e6d : 0x849b36),
      0.22 * age + seasonal * 0.46,
    );
    const point = (t: number, w = 0, drop = 0): V => {
      const angle = elevation - curl * t;
      // Integrate the changing tangent rather than bending a flat sheet.
      const r = ((sin(elevation) - sin(angle)) * length) / curl;
      const h = ((cos(angle) - cos(elevation)) * length) / curl;
      const s = w + sweep * t * t;
      return [
        root[0] + C * r - S * s,
        root[1] + h + drop,
        root[2] + S * r + C * s,
      ];
    };
    // A sheathing petiole turning into a thin midrib. Negative texture V
    // distinguishes it from the photographed bark and the fine leaflets.
    const rib = new T.Color(dry ? 0x8b6433 : 0x84873c);
    let last = 0;
    const n = 12;
    for (let j = 0; j <= n; j++) {
      const t = j / n,
        w = 0.009 + 0.033 * (1 - t) + 0.06 * Math.exp(-15 * t);
      const next = vertex(point(t, -w), 0, -0.25, rib, 0.69 + 0.36 * t);
      vertex(point(t, w), 1, -0.25, rib, 0.69 + 0.36 * t);
      if (j) strip(last, next);
      last = next;
    }
    // Leaflets grow in groups. Older ones hang lower, split, or fall.
    // The fast silhouette uses the same roots and tips as the folded blades.
    const count = (dry ? 24 : 34) + Math.floor(random() * 6);
    for (const side of [-1, 1]) {
      let group = 0,
        twist = 0;
      for (let k = 0; k < count; k++) {
        if (k % 4 === 0) {
          group = random();
          twist = (random() - 0.5) * 0.31;
        }
        if (random() < (dry ? 0.22 : 0.037)) continue;
        const v = (k + 0.37 + 0.21 * random()) / count,
          t = 0.105 + 0.851 * v;
        const size =
          (0.05 + 0.625 * Math.pow(sin(Math.PI * v), 0.55)) *
          (0.8 + 0.23 * random() + 0.13 * group) *
          (0.78 + 0.22 * uncut);
        const bend =
          0.25 + 0.26 * group + 0.39 * random() + (dry ? 0.57 : 0) - age * 0.17;
        const reach = ((0.24 + 0.59 * v + 0.11 * random()) * size) / length;
        const wide = ((0.298 + 0.147 * random()) * 0.851) / count;
        const base = 0.012 + (1 - t) * 0.016;
        const roll = (random() - 0.5) * 0.028;
        const blade = (s: number, u: number): V => {
          const along = t + reach * s + u * wide * (1 - 0.46 * s);
          const lateral = base + size * s * (1 - 0.26 * s);
          const drop = size * ((0.06 + twist) * s - bend * s * s) + u * roll;
          return point(along, side * lateral, drop);
        };
        const l = (0.81 + 0.29 * random()) * (0.72 + 0.32 * v);
        temp.copy(light).lerp(faded, dry ? 0.23 : random() ** 9 * 0.18);
        const p = vertex(blade(0, -1), 0, -1, temp, l * 0.8);
        vertex(blade(0, 1), 1, -1, temp, l * 0.8);
        vertex(blade(0.52, -1), 0, -1.52, temp, l * 1.08);
        vertex(blade(0.52, 1), 1, -1.52, temp, l * 1.08);
        vertex(blade(1, 0), 0.5, -2, temp, l * 1.23);
        full.push(p, p + 1, p + 2, p + 2, p + 1, p + 3, p + 2, p + 3, p + 4);
        small.push(p, p + 1, p + 4);
      }
    }
  }
  g.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new T.Float32BufferAttribute(rgb, 3));
  g.setIndex(full);
  g.computeVertexNormals();
  const normal = g.getAttribute("normal");
  for (let i = 0; i < barkVertices; i++) {
    const angle = uv[i * 2] * tau;
    normal.setXYZ(i, cos(angle), 0.02, sin(angle));
  }
  g.setIndex([...full, ...small]);
  g.setDrawRange(0, full.length);
  g.userData.fine = full.length;
  g.userData.proxy = small.length;
  return g;
}
