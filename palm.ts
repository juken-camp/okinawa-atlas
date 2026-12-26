import { streetImage } from "./drive-assets";
import * as T from "three";
type V = [number, number, number];
const white = new T.Color();
const cube = new T.BoxGeometry().toNonIndexed();
export class Batch {
  p: number[] = [];
  uv: number[] = [];
  colors: number[] = [];
  tri(a: V, b: V, c: V, color = 0xffffff, uv = [0, 0, 1, 0, 1, 1]) {
    this.p.push(...a, ...b, ...c);
    this.uv.push(...uv);
    const { r, g, b: blue } = white.setHex(color);
    for (const pt of [a, b, c]) this.colors.push(r, g, blue);
  }
  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    col: number,
    angle = 0,
  ) {
    const v = cube.attributes.position,
      C = Math.cos(angle),
      S = Math.sin(angle);
    const point = (i: number): V => [
      x + C * v.getX(i) * w + S * v.getZ(i) * d,
      y + v.getY(i) * h,
      z - S * v.getX(i) * w + C * v.getZ(i) * d,
    ];
    for (let i = 0; i < v.count; i += 3)
      this.tri(point(i), point(i + 1), point(i + 2), col);
  }
  quad(a: V, b: V, c: V, d: V, col: number, u = 0, v = 0, r = 1, t = 1) {
    this.tri(a, b, c, col, [u, v, r, v, r, t]);
    this.tri(a, c, d, col, [u, v, r, t, u, t]);
  }
  mesh(m: T.Material, parent: T.Group, shadow = true) {
    if (!this.p.length) return;
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new T.Float32BufferAttribute(this.colors, 3));
    g.computeVertexNormals();
    const mesh = new T.Mesh(g, m);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
}
// Decorative planting, never a survey of the species at this position.
// One instanced material for textured trunks and folded pinnae (negative V).
export function coconut(random: () => number, redraw = () => {}) {
  const tree = new T.Group(),
    b = new Batch();
  const sides = 16,
    stages = 20;
  const stem = (h: number, a: number, r: number): V => [
    0.15 * Math.sin(h * 0.62) + r * Math.cos(a),
    h,
    0.033 * h + r * Math.sin(a),
  ];
  const radius = (h: number) =>
    0.172 -
    0.008 * h +
    0.089 * Math.exp(-6 * Math.max(h, 0)) +
    0.04 * T.MathUtils.smoothstep(h, 4.14, 4.57);
  for (let k = 0; k < stages; k++) {
    const low = k === 0 ? -0.18 : (k - 1) * 0.25,
      high = k * 0.25;
    const color =
      k < 2 ? 0x767064 : k < 4 ? 0xb9b6a7 : k > 16 ? 0x8f8651 : 0xc6beaa;
    for (let i = 0; i < sides; i++) {
      const a = (i * 2 * Math.PI) / sides,
        c = ((i + 1) * 2 * Math.PI) / sides;
      b.quad(
        stem(low, c, radius(low)),
        stem(low, a, radius(low)),
        stem(high, a, radius(high)),
        stem(high, c, radius(high)),
        color,
        (i + 1) / sides,
        0.2 + low * 0.49,
        i / sides,
        0.2 + high * 0.49,
      );
    }
  }
  const trunkVertices = b.p.length / 3;
  for (let j = 0; j < 24; j++) {
    const a = j * 2.4 + 0.26 * random(),
      x = Math.cos(a),
      z = Math.sin(a),
      tier = j / 24;
    const reach = 1.08 + 1.92 * Math.sin(tier * 2.85) + random() * 0.41;
    const curl = 2.72 + 0.72 * random(),
      up = 0.6 + tier * 4.85 + random() * 0.69;
    const lean = (random() - 0.5) * 0.68;
    function leaf(t: number, w = 0, v = 0): V {
      const r = t * reach * (1.18 - 0.18 * t),
        s = w + lean * t * t;
      return [
        x * r - z * s,
        4.5 + t * (up - curl * t) + v,
        0.15 + z * r + x * s,
      ];
    }
    const dry = j <= 2;
    const palette = dry
      ? [0x847043, 0x705336, 0x998251, 0x947c47]
      : [0x3c6130, 0x507a28, 0x658738, 0x415f21, 0x587438, 0x31501b, 0x919937];
    const uv = [0, -1, 1, -1, 1, -1];
    for (let i = 0; i < 12; i++) {
      const t = i / 12,
        u = (i + 1) / 12,
        r = 0.06 - 0.052 * t;
      b.quad(
        leaf(t, -r),
        leaf(t, r),
        leaf(u, r - 0.004),
        leaf(u, -r + 0.004),
        dry ? 0x765328 : 0x878441,
        0,
        -1,
        1,
        -1,
      );
    }
    const count = 23;
    for (const d of [-1, 1])
      for (let k = 1; k < count; k++) {
        const t = (k + 0.32 * random()) / count;
        if (random() < 0.028) continue;
        const width =
          (0.055 + 0.53 * Math.pow(Math.sin(t * 3.14), 0.75)) *
          (0.84 + 0.24 * random());
        const col = palette[Math.floor(random() * palette.length)];
        const advance = 0.08 + 0.073 * t;
        const down = 0.43 + 0.83 * random();
        const mid = leaf(t + advance * 0.38, d * width * 0.51, -width * 0.23);
        const tip = leaf(t + advance, d * width, -width * down);
        const far = leaf(
          t + advance * 0.38 + 0.032,
          d * width * 0.56,
          -width * 0.19,
        );
        const root = leaf(t),
          next = leaf(t + 0.042);
        b.tri(root, next, far, col, uv);
        b.tri(root, far, mid, col, uv);
        b.tri(mid, far, tip, col, uv);
      }
  }
  const bark = streetImage("street/bark.webp", "#c7ad8b", redraw);
  const normal = streetImage(
    "street/bark-normal.webp",
    "#8080ff",
    redraw,
    false,
  );
  for (const map of [bark, normal]) map.wrapS = map.wrapT = T.RepeatWrapping;
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.8,
    map: bark,
    normalMap: normal,
    normalScale: new T.Vector2(0.73, 0.73),
  });
  material.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <map_fragment>",
        `
        if(vMapUv.y>=0.){
          #include <map_fragment>
        }
      `,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `
        if(vMapUv.y>=0.){
          #include <normal_fragment_maps>
        } else {
          // Thin leaf blades also transmit some skylight from above.
          normal=normalize(normal+viewMatrix[1].xyz*.41);
        }
      `,
      );
  };
  const mesh = b.mesh(material, tree)!;
  const normals = mesh.geometry.getAttribute("normal");
  for (let i = 0; i < trunkVertices; i++) {
    const angle = b.uv[i * 2] * Math.PI * 2;
    normals.setXYZ(i, Math.cos(angle), 0.02, Math.sin(angle));
  }
  return tree;
}
