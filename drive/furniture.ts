import * as T from "three";
import { Batch } from "./palm.ts";
import { trimMaterial } from "./split-system.ts";
import { registerDisplays } from "./emitters.ts";
import { receiveBlockLight } from "./block-light.ts";
import { night } from "./day-cycle.ts";
import { streetImage } from "./drive-assets.ts";
import type { PlacedFixture } from "./furniture-sites.ts";

type V = [number, number, number];

// The lit display is a separate surface from the metal cabinet so that
// directional shadows, reflections and night lighting can change in motion.
// Slats, vents and post plates share the same sampler and draw submission.
function surfaceMaterial(redraw: () => void, wet: { value: number }) {
  const mat = new T.MeshStandardMaterial({
    map: streetImage("street/refreshments.webp", "#b8aea0", redraw),
    vertexColors: true,
    roughness: 0.67,
    metalness: 0.065,
  });
  mat.onBeforeCompile = (s) => {
    receiveBlockLight(s);
    Object.assign(s.uniforms, { afterDark: night, wetFixture: wet });
    s.fragmentShader =
      "uniform float afterDark,wetFixture;\n" +
      s.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
        #include <map_fragment>
        vec2 localSign = vec2(fract(vMapUv.x*4.),vMapUv.y);
        float widthPx=clamp(fwidth(vMapUv.y)*2.,.004,.09);
        float cabinet=1.-step(.75,vMapUv.x);
        float pane=cabinet*smoothstep(.414-widthPx,.414+widthPx,localSign.y)
          *(1.-smoothstep(.96-widthPx,.96+widthPx,localSign.y))
          *(1.-smoothstep(.44-widthPx,.44+widthPx,abs(localSign.x-.5)));
        float tray=cabinet*(1.-smoothstep(.050,.065,abs(localSign.y-.177)))
          *(1.-smoothstep(.295,.32,abs(localSign.x-.412)));
        float timber=(1.-cabinet)*(1.-step(.255,vMapUv.y));
        // A slightly faded sun-facing paint and fine runoff below the glass.
        float streak=sin(localSign.x*124.+sin(localSign.x*183.)*2.);
        float dirt=pow(1.-localSign.y,5.)*(.069+.034*streak);
        diffuseColor.rgb *= vec3(1.)-cabinet*dirt*vec3(.67,.89,1.);
        diffuseColor.rgb *= mix(1.,1.21+afterDark*.93,pane);
      `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
        #include <roughnessmap_fragment>
        roughnessFactor = mix(.48+.30*timber,.16,max(pane,tray))*(1.-.31*wetFixture);
      `,
        )
        .replace(
          "#include <emissivemap_fragment>",
          `
        #include <emissivemap_fragment>
        totalEmissiveRadiance+=diffuseColor.rgb*vec3(.86,.98,1.)*pane*(.12+.405*afterDark);
      `,
        );
  };
  return mat;
}

// Keep a single owner across cell rebuilds. The last material.dispose()
// releases its shader program even if the next batch has the same key.
// Only allocate the variants this neighbourhood actually draws.
export function fixtureMaterials(redraw: () => void, wet: { value: number }) {
  type Part = "plain" | "split" | "panels";
  let stock: Partial<Record<Part, T.MeshStandardMaterial>> | undefined = {};
  function active() {
    if (!stock) throw new Error("Fixture materials already disposed");
    return stock;
  }
  return {
    trim(units: number) {
      return (active()[units ? "split" : "plain"] ??= trimMaterial(units, redraw, wet));
    },
    panels() {
      return (active().panels ??= surfaceMaterial(redraw, wet));
    },
    owns(m: T.Material) {
      return m === stock?.plain || m === stock?.split || m === stock?.panels;
    },
    dispose() {
      const parts = stock;
      stock = undefined;
      if (parts) for (const material of Object.values(parts)) material.dispose();
    },
  };
}

export function furnish(
  placed: PlacedFixture[],
  parent: T.Group,
  trim: Batch,
  contact: number[],
  panelMaterial: () => T.MeshStandardMaterial,
) {
  const panels = new Batch();
  const lightBoxes: { at: T.Vector3; axis: T.Vector3 }[] = [];
  let vendors = 0,
    boxes = 0,
    benches = 0,
    measured = 0;
  for (const q of placed) {
    const { x, y, z, yaw, seed, near, features, width: w, depth: d } = q;
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const pt = (a: number, h: number, b: number): V => [
      x + c * a + s * b,
      y + h,
      z - s * a + c * b,
    ];
    const block = (
      a: number,
      h: number,
      b: number,
      dx: number,
      dy: number,
      dz: number,
      col: number,
    ) => trim.box(...pt(a, h, b), dx, dy, dz, col, yaw);
    const shade = (a: number, b: number, r: number) => {
      const [u, , v] = pt(a, 0, b);
      contact.push(u, v, r);
    };
    const front = (
      a: number,
      b: number,
      h0: number,
      h1: number,
      depth: number,
      uv: number[],
      color = 0xffffff,
    ) =>
      panels.quad(
        pt(a, h0, depth),
        pt(b, h0, depth),
        pt(b, h1, depth),
        pt(a, h1, depth),
        color,
        uv[0],
        uv[1],
        uv[2],
        uv[3],
      );
    const bevel = (
      width: number,
      depth: number,
      h0: number,
      h1: number,
      cap: number,
      col: number,
    ) => {
      const a = width / 2,
        b = depth / 2;
      const corners = [
        [-a, b - cap],
        [-a + cap, b],
        [a - cap, b],
        [a, b - cap],
        [a, -b + cap],
        [a - cap, -b],
        [-a + cap, -b],
        [-a, -b + cap],
      ];
      for (let i = 0; i < 8; i++) {
        const [u, v] = corners[i],
          [k, l] = corners[(i + 1) % 8];
        trim.quad(pt(u, h0, v), pt(k, h0, l), pt(k, h1, l), pt(u, h1, v), col);
        trim.tri(pt(0, h1, 0), pt(u, h1, v), pt(k, h1, l), col);
        trim.tri(pt(0, h0, 0), pt(k, h0, l), pt(u, h0, v), col);
      }
    };
    if (q.directed) measured++;
    if (q.kind === "自販機") {
      vendors++;
      const slot =
        features === 1
          ? 1
          : features === 3
            ? 2
            : features
              ? 0
              : [0, 1, 0, 2, 0, 1][seed % 6];
      const color =
        features === 4
          ? 0xdfb14d
          : features === 5
            ? 0x999f9e
            : [0xd6d2bf, 0xb32523, 0x254472][slot];
      const head = 1.87,
        base = 0.14,
        depth = 0.349;
      for (const i of [-1, 1]) {
        shade(w * 0.34 * i, 0, 0.55);
        block(i * w * 0.357, 0.016, 0, 0.189, 0.2, d, 0x979692);
        block(i * w * 0.357, 0.13, 0, 0.153, 0.039, d - 0.11, 0x353936);
      }
      bevel(w, 0.69, base, head, 0.021, color);
      const edge = slot === 0 ? 0xe0dcca : 0xedede6;
      front(-w * 0.483, w * 0.483, base + 0.018, head - 0.019, depth, [
        slot * 0.25 + 0.002,
        0.003,
        slot * 0.25 + 0.248,
        0.997,
      ]);
      if (!near) continue;
      lightBoxes.push({
        at: new T.Vector3(...pt(0, 1.315, depth + 0.033)),
        axis: new T.Vector3(0.84 * s, -0.58, 0.84 * c),
      });
      // Door seal, bevels, edge protectors and feet, distinct from the
      // printed labels and cans represented in the light box.
      for (const i of [-1, 1]) {
        block(i * 0.485 * w, 1.008, depth - 0.014, 0.029, 1.717, 0.079, edge);
        block(
          i * 0.423 * w,
          1.322,
          depth + 0.014,
          0.014,
          0.914,
          0.034,
          0xc4c9c6,
        );
        block(i * 0.36 * w, 0.127, 0.338, 0.063, 0.045, 0.074, 0x414744);
        block(
          i * (w * 0.5 - 0.002),
          1.006,
          depth - 0.099,
          0.011,
          1.71,
          0.009,
          0x555853,
        );
        // Lower ventilation panel on both sides, facing out.
        const a = i * w * 0.5 + 0.003 * i;
        panels.quad(
          pt(a, 0.239, 0.17 * i),
          pt(a, 0.239, -0.25 * i),
          pt(a, 0.487, -0.25 * i),
          pt(a, 0.487, 0.17 * i),
          0xbabab8,
          0.766,
          0.298,
          0.983,
          0.44,
        );
      }
      block(0, head - 0.01, depth - 0.016, w - 0.016, 0.029, 0.078, edge);
      block(0, 0.165, depth, 0.939 * w, 0.014, 0.022, edge);
      for (const h of [0.86, 1.787])
        block(0, h, depth + 0.01, w * 0.856, 0.019, 0.044, 0xafb3b1);
      block(-0.08 * w, 0.553, depth + 0.018, w * 0.61, 0.018, 0.055, 0x505055);
      block(0.252 * w, 0.731, depth + 0.011, 0.089, 0.016, 0.057, 0x35393c);
      block(0.359 * w, 0.648, depth + 0.013, 0.095, 0.018, 0.05, 0x35393c);
    } else if (q.kind === "ポスト") {
      boxes++;
      shade(0, 0, 0.48);
      const red = seed % 3 ? 0xbc261e : 0xb3372d;
      block(0, 0.016, 0, 0.38, 0.21, 0.33, 0x858382);
      block(0, 0.489, 0, 0.188, 0.77, 0.181, 0x2c3130);
      bevel(w, d, 0.79, 1.377, 0.027, red);
      bevel(w + 0.014, d + 0.013, 1.368, 1.414, 0.022, 0xc1271e);
      const f = d * 0.5 + 0.0018;
      front(-0.291, 0.291, 0.797, 1.369, f, [0.752, 0.502, 0.998, 0.996]);
      if (near) {
        block(0, 1.367, f, 0.6, 0.014, 0.022, 0x411915);
        for (const i of [-1, 1]) {
          block(i * 0.14, 1.285, f + 0.025, 0.231, 0.018, 0.062, 0x9a9c92);
          block(i * 0.298, 1.062, f - 0.014, 0.022, 0.54, 0.034, red);
          block(i * 0.317, 1.08, 0.041, 0.013, 0.083, 0.033, 0x352622);
          block(i * 0.318, 1.248, -0.104, 0.01, 0.064, 0.123, 0xe4ddd3);
        }
      }
    } else {
      benches++;
      const finish = (features >> 2) & 7,
        noBack = (features & 3) === 2;
      const supports = w < 1.95 ? [-0.35, 0.35] : [-0.39, 0, 0.39];
      const hard = finish === 2 || finish === 3;
      const steel = hard ? 0x92938d : [0x44504d, 0x454340, 0x646560][seed % 3];
      const paint = [
        0x985632, 0x874e2c, 0xb9b7a8, 0xbdbeb5, 0x66807d, 0x407fa2,
      ][finish];
      const wood = finish < 2;
      for (const i of supports) {
        const a = i * w;
        const foot = hard ? 0.18 : 0.081;
        shade(a, 0, 0.412);
        block(a, 0.151, 0, foot, 0.511, 0.36, steel);
        if (!hard) {
          block(a, 0.012, 0, 0.145, 0.064, 0.44, steel);
          block(a, 0.368, 0, 0.095, 0.076, 0.467, steel);
        }
        if (!noBack) block(a, 0.597, -0.19, foot * 0.7, 0.536, 0.052, steel);
      }
      const slat = (
        i: number,
        h: number,
        z: number,
        ht: number,
        dz: number,
        seat: boolean,
      ) => {
        block(0, h, z, w, ht, dz, paint);
        if (!near || !wood) return;
        const angle = (seed + i * 2371) % 3;
        const v0 = 0.009 + 0.057 * angle,
          v1 = v0 + 0.089;
        const frontZ = z + dz * 0.5,
          top = h + ht * 0.5;
        const col = [0xf9eae5, 0xe9dddd, 0xf0d5bc][(i + seed) % 3];
        if (seat)
          panels.quad(
            pt(-w / 2, top + 0.0017, frontZ),
            pt(w / 2, top + 0.0017, frontZ),
            pt(w / 2, top + 0.0017, z - dz * 0.5),
            pt(-w / 2, top + 0.0017, z - dz * 0.5),
            col,
            0.753,
            v0,
            0.995,
            v1,
          );
        front(
          -w * 0.5,
          w * 0.5,
          h - ht * 0.5,
          top,
          frontZ + 0.0019,
          [0.753, v0, 0.995, v1],
          col,
        );
      };
      if (hard) {
        block(0, 0.431, 0, w, 0.105, 0.479, paint);
        if (!noBack) block(0, 0.69, -0.213, w, 0.408, 0.086, paint);
      } else {
        for (let i = 0; i < 5; i++)
          slat(i, 0.434, 0.092 * (i - 2), 0.057, 0.081, true);
        if (!noBack)
          for (let i = 0; i < 3; i++)
            slat(i, 0.616 + 0.114 * i, -0.139 - 0.015 * i, 0.099, 0.052, false);
      }
    }
  }
  if (panels.p.length) {
    const mesh = panels.mesh(panelMaterial(), parent, false);
    if (mesh) registerDisplays(mesh, lightBoxes);
  }
  return {
    drinkCabinets: vendors,
    mailBoxes: boxes,
    parkSeats: benches,
    knownHeadings: measured,
  };
}
