import * as T from "three";
import { Batch } from "./palm";
type V = [number, number, number];

// The survey describes exterior wall segments, not what businesses occupy them.
// Fit the decorative shopfront inside each wall, leaving room for pedestrians.
export function arcade(
  texture: T.Texture,
  group: T.Group,
  props: Batch,
  evening: { value: number },
) {
  const panels = new Batch(),
    shadow = new Batch(),
    fabric = new Batch();
  const cloth = [
    0xb31f15, 0x233956, 0x007960, 0x962b22, 0x137d90, 0xede0c0, 0x582646,
    0x183870,
  ];
  const counter = [0, 2, 4, 6, 7];
  function fit(
    pos: (u: number, v: number, k: number) => V,
    angle: number,
    width: number,
    style: number,
    clearance: number,
  ) {
    if (width < 2.68 || clearance < 0.45) return;
    const count = Math.max(1, Math.round(width / 6.2));
    const w = width / count;
    for (let j = 0; j < count; j++) {
      const type = (style + j * 3) % 8;
      const middle = (j + 0.5 - count * 0.5) * w;
      const at = (x: number, y: number, z: number) => pos(middle + x, y, z);
      function box(
        x: number,
        y: number,
        z: number,
        a: number,
        b: number,
        c: number,
        color: number,
      ) {
        props.box(...at(x, y, z), a, b, c, color, angle);
      }
      const l = -w * 0.5 + 0.06,
        r = -l;
      function face(
        a: number,
        b: number,
        y: number,
        h: number,
        k: number,
        u0: number,
        v0: number,
        u1: number,
        v1: number,
        tint = 0xffffff,
      ) {
        const u = (v: number) => (type % 2) * 0.5 + 0.006 + v * 0.488;
        const v = (t: number) =>
          0.75 - Math.floor(type / 2) * 0.25 + 0.004 + t * 0.242;
        panels.quad(
          at(a, y, k),
          at(b, y, k),
          at(b, h, k),
          at(a, h, k),
          tint,
          u(u0),
          v(v0),
          u(u1),
          v(v1),
        );
      }
      face(l, r, -0.04, 3.12, 0.095, 0, 0, 1, 1);
      // Recessed jambs and lintels prevent edges melting into the neighbour.
      for (const side of [l, r])
        box(
          side,
          1.51,
          0.125,
          0.115,
          3.21,
          0.24,
          type % 3 === 0 ? 0x512916 : 0x888986,
        );
      box(0, 2.32, 0.176, w, 0.072, 0.23, 0x453733);
      box(0, 0.125, 0.245, w, 0.16, 0.45, 0x888581);
      const overhang = Math.min(clearance, 0.86 + 0.19 * (type % 3));
      if (counter.includes(type) && overhang > 0.56) {
        const side = type % 3 === 0 ? -1 : 1,
          center = side * w * 0.268;
        const size = Math.min(w * 0.36, 1.97);
        const k = overhang * 0.8;
        box(center, 0.59, k / 2, size, 0.85, k, 0x604736);
        face(
          center - size / 2,
          center + size / 2,
          0.18,
          1.19,
          k + 0.012,
          side < 0 ? 0.04 : 0.57,
          0.035,
          side < 0 ? 0.42 : 0.95,
          0.4,
        );
        box(center, 0.995, k * 0.48, size + 0.045, 0.055, k + 0.085, 0x856044);
        for (let row = 0; row < 2; row++) {
          for (let i = 0; i < 7; i++) {
            const height = 0.14 + 0.12 * Math.sin(type * 3 + i) ** 2;
            const x = center + (size * (i - 3)) / 7.2;
            box(
              x,
              1.03 + height * 0.5 + row * 0.13,
              k * (0.72 - row * 0.32),
              size * 0.13,
              height,
              0.19,
              [0xdb9e34, 0xc34527, 0xffca72, 0x78553c, 0x998956][
                (i + type + row) % 5
              ],
            );
          }
        }
      }
      if (type % 3 !== 1) {
        // Individual canvas strips, a hanging valance, and supports below the eaves.
        const n = type === 5 || type === 2 ? 19 : 1;
        for (let i = 0; i < n; i++) {
          const a = l + ((r - l) * i) / n,
            b = l + ((r - l) * (i + 1)) / n,
            col = i % 2 ? 0xe1dbbe : cloth[type];
          fabric.quad(
            at(a, 2.83, 0.15),
            at(b, 2.83, 0.15),
            at(b, 2.47, overhang),
            at(a, 2.47, overhang),
            col,
          );
          fabric.quad(
            at(a, 2.47, overhang),
            at(b, 2.47, overhang),
            at(b, 2.27, overhang),
            at(a, 2.27, overhang),
            col,
          );
        }
        for (const x of [l + 0.11, r - 0.11])
          box(x, 2.43, overhang / 2, 0.045, 0.045, overhang, 0x6e6560);
      }
      // AO at the foot of the display, sloped strips tucked against the wall.
      shadow.quad(
        at(l, 0.17, 0.08),
        at(r, 0.17, 0.08),
        at(r, 0.17, overhang + 1),
        at(l, 0.17, overhang + 1),
        0xffffff,
      );
    }
  }
  function finish() {
    const front = new T.MeshStandardMaterial({
      map: texture,
      vertexColors: true,
      side: T.DoubleSide,
      roughness: 0.72,
    });
    front.onBeforeCompile = (s) => {
      s.uniforms.evening = evening;
      s.fragmentShader =
        "uniform float evening;\n" +
        s.fragmentShader.replace(
          "#include <emissivemap_fragment>",
          `
    float paper=dot(diffuseColor.rgb,vec3(.21,.72,.07));
    totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.76,.53)*(.14+evening*(.48+1.6*paper));
   `,
        );
    };
    panels.mesh(front, group);
    fabric.mesh(
      new T.MeshStandardMaterial({
        vertexColors: true,
        side: T.DoubleSide,
        roughness: 0.95,
      }),
      group,
    );
    const shade = new T.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      color: 0x1b1422,
      side: T.DoubleSide,
    });
    shade.onBeforeCompile = (s) => {
      s.vertexShader =
        "varying float reach;\n" +
        s.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nreach=uv.y;",
        );
      s.fragmentShader =
        "varying float reach;\n" +
        s.fragmentShader.replace(
          "#include <opaque_fragment>",
          "diffuseColor.a=.53*pow(1.-reach,2.);\n#include <opaque_fragment>",
        );
    };
    shadow.mesh(shade, group, false);
  }
  return { fit, finish };
}
