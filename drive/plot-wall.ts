import * as T from "three";
import { streetImage } from "./drive-assets";
import { Batch } from "./palm";
import { wallInterval, type Plot } from "./plots";
import { wet } from "./light";
import { roadGrade } from "./verge";
import type { LandLevel } from "./land-contact";
type V = [number, number, number];
type Road = { w: number; d: number; y: number };

// Geographic line and, where available, height are mapped. Construction,
// cap, wire mesh, age and the fall-back heights are visual approximations.
function concrete(refresh: () => void) {
  const tile = (suffix: string, base: string, colour = false) => {
    const image = streetImage(
      "kokusai/concrete_wall_004" + suffix + ".webp",
      base,
      refresh,
      colour,
    );
    image.wrapS = image.wrapT = T.RepeatWrapping;
    return image;
  };
  const m = new T.MeshStandardMaterial({
    map: tile("Diffuse", "#aba89b", true),
    normalMap: tile("nor_gl", "#8080ff"),
    normalScale: new T.Vector2(0.74, 0.74),
    roughnessMap: tile("arm", "#ffec00"),
    vertexColors: true,
    side: T.DoubleSide,
  });
  m.onBeforeCompile = (s) => {
    s.uniforms.rain = wet;
    s.fragmentShader =
      "uniform float rain;\n" +
      s.fragmentShader
        .replace(
          "#include <color_fragment>",
          `
      #include <color_fragment>
      vec2 p=vMapUv*3.2;
      float upright=1.-abs(dot(normalize(vNormal),viewMatrix[1].xyz));
      // Stagger joints in the precast 400x200 mm blocks, with moss and
      // rain streaks starting at the ground. Fade detail below one pixel.
      vec2 cell=p*vec2(2.5,5.);
      vec2 dx=fwidth(cell);
      cell.x+=.5*mod(floor(cell.y),2.);
      vec2 d=abs(fract(cell-.5)-.5);
      vec2 mortar=(1.-smoothstep(vec2(.004),vec2(.016,.03)+dx*.58,d))*(1.-smoothstep(.12,.67,dx));
      float slot=max(mortar.x,mortar.y)*upright;
      float stain=texture2D(map,vMapUv*vec2(1.9,.24)).g;
      float age=1.-smoothstep(.02,.25+.35*stain,p.y);
      vec3 patina=mix(vec3(.93,.85,.71),vec3(.23,.31,.17),age);
      diffuseColor.rgb*=mix(vec3(1.),patina,.3+.53*age)*(.87+stain*.54);
      diffuseColor.rgb*=(1.-.36*slot)*(1.-rain*.24);
    `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
      #include <roughnessmap_fragment>
      roughnessFactor=mix(max(.64,roughnessFactor),.41,rain);
    `,
        );
  };
  return m;
}

function netting() {
  // Resolve the projected wire width analytically. Alpha-tested depth or a
  // solid shadow for the whole quad would turn these fences into grey walls.
  const m = new T.MeshStandardMaterial({
    color: 0x798582,
    roughness: 0.56,
    metalness: 0.35,
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
  });
  m.onBeforeCompile = (s) => {
    s.vertexShader =
      "varying vec2 meshMetres;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nmeshMetres=uv;",
      );
    s.fragmentShader =
      "varying vec2 meshMetres;\n" +
      s.fragmentShader.replace(
        "#include <color_fragment>",
        `
      #include <color_fragment>
      vec2 q=vec2(meshMetres.x+meshMetres.y,meshMetres.x-meshMetres.y)*12.;
      vec2 w=max(fwidth(q),vec2(.002));
      vec2 d=abs(fract(q)-.5);
      vec2 wire=clamp((.022+.50*w-d)/w,0.,1.)*min(vec2(.044)/w,1.);
      wire=mix(wire,vec2(.044),smoothstep(.23,.73,w));
      diffuseColor.a*=min(1.,wire.x+wire.y);
    `,
      );
  };
  return m;
}

export function plotWalls(
  rows: Plot[],
  ox: number,
  oz: number,
  ground: (x: number, z: number) => number,
  nearest: (x: number, z: number) => Road,
  lane: (x: number, z: number) => boolean,
  boundary: (a: V, b: V) => void,
  fixed: T.Group,
  trim: Batch,
  refresh: () => void,
  land?: LandLevel,
) {
  const core = new Batch(),
    net = new Batch();
  const range = innerWidth < 800 ? 82 : 106;
  let drawn = 0,
    fences = 0,
    tagged = 0;
  const limit = innerWidth < 800 ? 320 : 530;
  // Discard distant segments *before* subdividing long farm and base
  // fences. Use a stable step along each original line when travelling.
  const segments = [];
  for (const {
    kind,
    rings: [path],
    height,
  } of rows) {
    for (let i = 2; i < path.length; i += 2) {
      const x = path[i - 2] - ox,
        z = path[i - 1] - oz,
        dx = path[i] - ox - x,
        dz = path[i + 1] - oz - z;
      const clip = wallInterval(x, z, x + dx, z + dz, range);
      if (!clip) continue;
      const length = Math.hypot(dx, dz);
      const steps = Math.ceil(length / 2.14);
      for (
        let k = Math.floor(clip[0] * steps);
        k < Math.ceil(clip[1] * steps);
        k++
      ) {
        const u = x + (dx * k) / steps,
          v = z + (dz * k) / steps;
        const d = u * u + v * v;
        if (d > range ** 2) continue;
        segments.push({
          x: u,
          z: v,
          dx: dx / steps,
          dz: dz / steps,
          kind,
          height,
          length: length / steps,
          off: (k * length) / steps,
          d,
        });
      }
    }
  }
  for (const { x, z, dx, dz, kind, height, length, off, d } of segments.sort(
    (a, b) => a.d - b.d,
  )) {
    if (drawn >= limit) break;
    const u = x + dx,
      v = z + dz;
    const a = nearest(x, z),
      b = nearest(u, v);
    if (
      a.d < a.w * 0.5 + 2.22 ||
      b.d < b.w * 0.5 + 2.22 ||
      lane(x, z) ||
      lane(u, v) ||
      lane(x + dx * 0.5, z + dz * 0.5)
    )
      continue;
    const y = land?.(x, z) ?? roadGrade(ground(x, z), a),
      end = land?.(u, v) ?? roadGrade(ground(u, v), b);
    if (Math.abs(end - y) > Math.min(1, length * 0.52)) continue;
    const fence = kind === 12;
    const h = T.MathUtils.clamp(
      height || (fence ? 1.62 : kind === 11 ? 1.08 : 1.34),
      0.25,
      4.8,
    );
    const left = (t: number, side: number, above: number): V => [
      x + t * dx + (side * dz) / length,
      y + t * (end - y) + above,
      z + t * dz - (side * dx) / length,
    ];
    const block = (
      low: number,
      top: number,
      r: number,
      colour: number,
      batch: Batch,
    ) => {
      const P = (t: number, s: number, h: number) => left(t, s * r, h);
      for (const s of [1, -1]) {
        const first = s === 1 ? 1 : 0,
          last = 1 - first;
        batch.quad(
          P(first, s, low),
          P(last, s, low),
          P(last, s, top),
          P(first, s, top),
          colour,
          (off + first * length) / 3.2,
          low / 3.2,
          (off + last * length) / 3.2,
          top / 3.2,
        );
        batch.quad(
          P(last, s, low),
          P(last, -s, low),
          P(last, -s, top),
          P(last, s, top),
          colour,
          0,
          low / 3.2,
          r / 1.6,
          top / 3.2,
        );
      }
      batch.quad(
        P(0, -1, top),
        P(1, -1, top),
        P(1, 1, top),
        P(0, 1, top),
        colour,
        off / 3.2,
        0,
        (off + length) / 3.2,
        r / 1.6,
      );
    };
    const depth = kind === 11 ? 0.142 : fence ? 0.068 : 0.087;
    const rise = fence ? 0.135 : h - 0.068;
    const tone = kind === 11 ? 0xaba293 : fence ? 0x9f998d : 0xe2dfd1;
    block(-0.34, rise, depth, tone, core);
    if (fence) {
      const metal = 0x727f7f;
      trim.box(x, y + h * 0.5, z, 0.058, h + 0.105, 0.058, metal);
      trim.box(u, end + h * 0.5, v, 0.058, h + 0.105, 0.058, metal);
      block(h - 0.044, h, 0.024, metal, trim);
      net.quad(
        left(0, 0, rise),
        left(1, 0, rise),
        left(1, 0, h),
        left(0, 0, h),
        0xffffff,
        off,
        0,
        off + length,
        h - rise,
      );
      fences++;
    } else if (d < 72 ** 2) {
      block(rise, h, depth + 0.024, 0xb4b6ae, core);
    }
    boundary([x, y, z], [u, end, v]);
    drawn++;
    if (height) tagged++;
  }
  if (core.p.length) core.mesh(concrete(refresh), fixed);
  if (net.p.length) net.mesh(netting(), fixed, false);
  return { drawn, fences, tagged };
}
