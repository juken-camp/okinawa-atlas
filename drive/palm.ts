import { receiveBlockLight } from "./block-light.ts";
import { streetImage } from "./drive-assets.ts";
import * as T from "three";
import { palmGeometry } from "./palm-fronds.ts";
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
  const tree = new T.Group();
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
    receiveBlockLight(s);
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <map_fragment>",
        `
        vec2 leafPixel=fwidth(vMapUv);
        if(vMapUv.y>=0.){
          #include <map_fragment>
          // Old annular leaf scars and the dark base of the shaft.
          float belt=abs(fract(vMapUv.y*10.6+.039*sin(vMapUv.x*18.85))-.5);
          float collar=1.-smoothstep(.018,.104,belt);
          diffuseColor.rgb*=1.-.32*collar*(1.-smoothstep(.008,.056,leafPixel.y));
        } else if(vMapUv.y<-.5){
          float pinna=-1.-vMapUv.y;
          float glint=1.-smoothstep(.014,.057+min(.22,leafPixel.x),abs(vMapUv.x-.5));
          // Warm, slightly dry tips and a line of reflected light at the fold.
          diffuseColor.rgb*=1.+glint*.28*(1.-smoothstep(.05,.67,leafPixel.x));
          diffuseColor.rgb*=mix(vec3(1.),vec3(1.39,.91,.66),smoothstep(.78,.99,pinna));
        }
      `,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        if(vMapUv.y<-.5)roughnessFactor=.54+.16*abs(vMapUv.x-.5);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `
        if(vMapUv.y>=0.){
          #include <normal_fragment_maps>
        } else {
          // Thin leaf blades also transmit some skylight from above.
          normal=normalize(normal*.81+viewMatrix[1].xyz*.57);
          // Modulate transmission with sky fill to avoid glowing foliage at dusk.
          totalEmissiveRadiance+=diffuseColor.rgb*min(vec3(.28),getAmbientLightIrradiance(ambientLightColor)*.17);
        }
      `,
      );
  };
  const mesh = new T.Mesh(palmGeometry(random), material);
  mesh.castShadow = mesh.receiveShadow = true;
  tree.add(mesh);
  return tree;
}
