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
// No surveyed species or crowns. A metre-scale procedural coconut palm complements
// the scanned tree model at the tighter planting positions along the shopping street.
export function coconut(random: () => number) {
  const tree = new T.Group(),
    b = new Batch();
  function trunk(h: number, a: number, w: number): V {
    return [
      0.16 * Math.sin(h * 0.62) + w * Math.cos(a),
      h,
      0.035 * h + w * Math.sin(a),
    ];
  }
  for (let k = 0; k < 38; k++)
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5,
        c = a + Math.PI / 5,
        h = k * 0.125,
        r = 0.195 - k * 0.0017;
      const tint = k > 33 ? 0x807946 : k % 3 ? 0x917b65 : 0x88705a;
      b.quad(
        trunk(h, c, r),
        trunk(h, a, r),
        trunk(h + 0.125, a, r * 0.93),
        trunk(h + 0.125, c, r * 0.93),
        tint,
      );
    }
  for (let j = 0; j < 21; j++) {
    const a = j * 2.4,
      x = Math.cos(a),
      z = Math.sin(a),
      tier = j / 21;
    const reach = 1.75 + Math.sin(tier * 3) * 1.35,
      up = 1.52 + tier * 2.82;
    function leaf(t: number, w = 0, v = 0): V {
      return [
        x * t * reach - z * w,
        4.55 + t * (up - 3.12 * t) + v,
        0.16 + z * t * reach + x * w,
      ];
    }
    const palette = [
      0x44591e, 0x47691c, 0x607c29, 0x334d14, 0x5b7619, 0x263f18, 0x849337,
    ];
    for (let k = 0; k < 26; k++) {
      const t = k / 26;
      b.quad(
        leaf(t, -0.025),
        leaf(t, 0.025),
        leaf(t + 0.041, 0.025),
        leaf(t + 0.041, -0.025),
        0x777636,
      );
      for (const d of [-1, 1]) {
        const w = (0.24 + Math.sin(t * 3.1) * 0.38) * (0.74 + random() * 0.32);
        const col = palette[Math.floor(random() * palette.length)];
        const root = leaf(t),
          mid = leaf(t + 0.06, d * w * 0.6, -w * 0.17),
          end = leaf(t + 0.137, w * d, -w * (0.48 + random() * 0.5));
        const other = leaf(t + 0.092, d * w * 0.6, -w * 0.17);
        b.quad(root, leaf(t + 0.033), other, mid, col);
        b.tri(mid, other, end, col);
      }
    }
  }
  b.mesh(
    new T.MeshStandardMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      roughness: 0.78,
    }),
    tree,
  );
  return tree;
}
