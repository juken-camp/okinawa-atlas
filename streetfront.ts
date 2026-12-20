import { lanterns } from "./lanterns";
import type { produce } from "./produce";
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
  arrange: Awaited<ReturnType<typeof produce>>["arrange"],
  boundary: (a: V, b: V) => void,
  ground: (s: number, x: number) => number,
  paper?: T.Texture,
) {
  const glow = lanterns(group, props, evening, paper);
  const panels = new Batch(),
    shadow = new Batch(),
    fabric = new Batch();
  const cloth = [
    0xb31f15, 0x233956, 0x007960, 0x962b22, 0x137d90, 0xede0c0, 0x582646,
    0x183870,
  ];
  const counter = [0, 2, 6, 7];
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
      // Skirt continues below the varying DEM grade instead of floating.
      box(0, -0.185, 0.245, w, 0.78, 0.45, 0x75695e);
      box(0, 0.202, 0.245, w, 0.029, 0.474, 0xb8aa98);
      boundary(at(l, 0, 0.48), at(r, 0, 0.48));
      for (const d of [-1, 1]) {
        const a = d < 0 ? l : r - 0.42;
        face(
          a,
          a + 0.42,
          0.216,
          2.31,
          0.321,
          (a - l) / (r - l),
          0.08,
          (a + 0.42 - l) / (r - l),
          0.75,
        );
        box(a + 0.21, 1.25, 0.184, 0.42, 2.12, 0.257, 0x503b30);
      }
      if (type === 1 || type === 3 || type === 6) {
        const kind = type === 1 ? 1 : type === 3 ? 0 : 3;
        for (const x of [l + 0.37, r - 0.37])
          glow.place(at, angle, kind, x, Math.min(0.625, clearance));
        if (type === 3 && w > 4)
          for (const x of [-0.75, 0, 0.75]) glow.place(at, angle, 2, x, 0.42);
      }
      // Recessed display frames and real returns on both sides of an entry.
      if (type === 5 || type === 4 || type === 7 || type === 1) {
        const frame = type === 1 ? 0x452d23 : 0x625549;
        for (const u of [-0.22, 0.22]) {
          const xx = w * u;
          box(xx, 1.27, 0.21, 0.075, 2.1, 0.25, frame);
          box(xx + 0.045, 1.27, 0.32, 0.027, 2.1, 0.065, 0x987856);
        }
        box(0, 2.26, 0.24, w * 0.48, 0.082, 0.26, frame);
      }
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
        boundary(at(center - size / 2, 0, k), at(center + size / 2, 0, k));
        if (type === 2 && k > 0.42) arrange(at, angle, center, size, k);
        else {
          // Sample the merchandise on the facade onto raised shelves.
          for (let row = 0; row < 2; row++) {
            const top = 1.03 + row * 0.18;
            const z = k * (0.88 - row * 0.31);
            box(
              center,
              top + 0.085,
              z - 0.115,
              size * 0.98,
              0.17,
              0.21,
              0x7c4e28,
            );
            face(
              center - size * 0.49,
              center + size * 0.49,
              top,
              top + 0.177,
              z + 0.005,
              0.08,
              0.22 + row * 0.066,
              0.42,
              0.286 + row * 0.066,
            );
            box(center, top, z, size, 0.025, 0.04, 0xc39d6c);
          }
        }
        for (const x of [center - size * 0.49, center + size * 0.49])
          box(x, 0.62, k, 0.045, 0.86, 0.046, 0x815131);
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
      const foot = (u: number, k: number): V => {
        const p = at(u, 0, k);
        p[1] = ground(-p[2], p[0]) + 0.153;
        return p;
      };
      shadow.quad(
        foot(l, 0.08),
        foot(r, 0.08),
        foot(r, overhang + 1),
        foot(l, overhang + 1),
        0xffffff,
      );
    }
  }
  function finish() {
    glow.finish();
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
    diffuseColor.rgb*=.84+.16*smoothstep(.05,.2,fract(vMapUv.y*4.));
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
