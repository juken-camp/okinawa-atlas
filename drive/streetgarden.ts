import { breeze } from "./breeze";
import * as T from "three";
import { Batch } from "./palm";
import { streetImage } from "./drive-assets";
type Point = [number, number, number];

// Interleave small crowns, rather than one camera-facing sprite. Cycles
// bakes the occlusion of each cluster from CC0 meshes in verge-assets.py.
// Normal and sun shadows still respond to the street and time of day.
export function planter(group: T.Group, redraw = () => {}, hedge = false) {
  const bed = new Batch();
  function fan(
    u: number,
    v: number,
    w: number,
    h: number,
    angle: number,
    tile: number,
    base: number,
    tilt: number,
  ) {
    const ex = Math.cos(angle),
      ez = Math.sin(angle);
    const corner = (a: number, t: number): Point => [
      u + a * w * ex - ez * t * tilt,
      base + t * h - (hedge ? 0.172 : 0),
      v + a * w * ez + ex * t * tilt,
    ];
    const x = (tile % 2) * 0.5,
      y = tile < 2 ? 0.5 : 0;
    // Crop empty margins within each tile, retaining a transparent gutter.
    const low = [0.06, 0.3, 0.02, 0.06][tile],
      high = [0.94, 0.74, 0.98, 0.91][tile];
    const tint = tile === 1 ? 0xc0ec99 : tile === 3 ? 0xc0e77f : 0xffffff;
    bed.quad(
      corner(-0.5, 0),
      corner(0.5, 0),
      corner(0.5, 1),
      corner(-0.5, 1),
      tint,
      x + 0.003,
      y + 0.5 * low,
      x + 0.497,
      y + high * 0.5,
    );
  }
  for (let i = 0; i < 6; i++) {
    const a = 2.4 * i,
      u = ((i % 2) - 0.5) * 0.45 + 0.03 * Math.cos(a),
      v = (Math.floor(i / 2) - 1) * 0.41 + 0.03 * Math.sin(a);
    const height = (hedge ? 0.505 : 0.28) + 0.056 * Math.cos(3.71 * i);
    for (const d of [a, a + 1.6]) {
      fan(u, v, 0.7, height, d, 1, 0.15, 0.088);
      fan(u, v, 0.56, 0.175, d + 0.8, 3, 0.145, 0.12);
    }
    if (hedge ? i === 2 || i === 3 : i === 0 || i === 3 || i === 5) {
      fan(u, v, 0.49, 0.36 + height * 0.45, a + 0.6, 0, 0.155, -0.08);
      fan(u, v, 0.5, 0.37 + height * 0.45, a + 2.1, 0, 0.15, 0.06);
      fan(u, v - 0.16, 0.4, 0.06, 0, 2, 0.34 + height * 0.41, 0.36);
    }
  }
  const m = new T.MeshStandardMaterial({
    map: streetImage("street/foliage.webp", "transparent", redraw),
    roughness: 0.85,
    side: T.DoubleSide,
    vertexColors: true,
    alphaTest: 0.37,
    alphaToCoverage: true,
  });
  m.onBeforeCompile = (s) => {
    s.vertexShader =
      "varying vec2 leaf;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        `
      #include <begin_vertex>
      leaf.x=position.y;
      leaf.y=.5;
      #ifdef USE_INSTANCING_COLOR
        // The local origin can move. Courtyard plants carry their own seed.
        leaf.y=fract(dot(instanceColor,vec3(5.1,2.3,1.8)));
      #elif defined(USE_INSTANCING)
        leaf.y=fract(sin(dot(instanceMatrix[3].xz,vec2(23.25,16.2)))*73.);
      #endif
    `,
      );
    s.fragmentShader =
      "varying vec2 leaf;\n" +
      s.fragmentShader
        .replace(
          "#include <color_fragment>",
          `
        #include <color_fragment>
        diffuseColor.rgb*=mix(vec3(.26,.34,.16),vec3(.97,1.04,.96),smoothstep(.04,.46,leaf.x));
        if(diffuseColor.r>diffuseColor.g*1.65 && leaf.y<.48){
          diffuseColor.rgb=mix(vec3(.1,.24,.034),vec3(.81,.7,.53),step(.32,leaf.y)) * max(.1,diffuseColor.r);
        }
      `,
        )
        .replace(
          "#include <normal_fragment_begin>",
          `
        #include <normal_fragment_begin>
        normal=normalize(normal*.33+viewMatrix[1].xyz);
      `,
        );
  };
  const sample = bed.mesh(m, new T.Group())!;
  const plants = new T.InstancedMesh(sample.geometry, m, 128);
  plants.receiveShadow = plants.castShadow = true;
  plants.frustumCulled = false;
  breeze(plants, "hedge");
  group.add(plants);
  return plants;
}

export function border(group: T.Group, redraw: () => void) {
  const base = new Batch();
  base.box(0, -0.04, 0, 0.98, 0.87, 0.99, 0x90867b);
  base.box(0, 0.38, 0, 0.99, 0.07, 1, 0x635546);
  for (const side of [-1, 1]) {
    base.box(side * 0.46, 0.43, 0, 0.08, 0.14, 1, 0xbab2a4);
    base.box(0, 0.43, side * 0.48, 0.85, 0.14, 0.04, 0xafa598);
  }
  const m = new T.MeshStandardMaterial({
    vertexColors: true,
    map: streetImage(
      "kokusai/concrete_wall_004Diffuse.webp",
      "#c6c2b9",
      redraw,
    ),
    roughness: 0.94,
  });
  m.onBeforeCompile = (s) => {
    s.vertexShader =
      "varying float soil;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        `
      #include <begin_vertex>
      soil=smoothstep(.02,.42,position.y);
    `,
      );
    s.fragmentShader =
      "varying float soil;\n" +
      s.fragmentShader.replace(
        "#include <color_fragment>",
        `
      #include <color_fragment>
      diffuseColor.rgb*=mix(.68,1.57,soil);
    `,
      );
  };
  const box = base.mesh(m, new T.Group())!;
  const inst = new T.InstancedMesh(box.geometry, m, 240);
  inst.frustumCulled = false;
  inst.receiveShadow = true;
  group.add(inst);
  return inst;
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
