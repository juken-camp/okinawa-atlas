import * as T from "three";
import { windClock } from "./breeze.ts";

// Poly Haven CC0 blade meshes in local coordinates. Only nearby patches
// need real leaves. The same sites retain the low detail clumps at range.
type Herb = {
  vertex: Float32Array;
  colour: Float32Array;
  triangles: Uint16Array;
};

export function readMeadow(data: ArrayBuffer) {
  const v = new DataView(data);
  if (data.byteLength < 20 || v.getUint32(0) !== 0x4f4b4731)
    throw Error("草の形状を読み取れません");
  const models: Herb[] = [];
  let start = 4;
  for (let i = 0; i < 4; i++) {
    const n = v.getUint16(start, true),
      m = v.getUint16(start + 2, true);
    start += 4;
    if (
      !n ||
      n > 400 ||
      m === 0 ||
      m % 3 ||
      m > 1020 ||
      start + n * 8 + m * 2 > v.byteLength
    )
      throw Error("草の頂点数が一致しません");
    const vertex = new Float32Array(n * 3),
      colour = new Float32Array(n * 3);
    for (let j = 0; j < n * 3; j += 3) {
      for (let k = 0; k < 3; k++)
        vertex[j + k] = v.getInt16(start + k * 2, true) / 16000;
      const c = v.getUint16(start + 6, true);
      start += 8;
      const l = 0.64 + 0.72 * Math.min(1, Math.max(0, vertex[j + 1]));
      colour[j] = l * ((c >> 11) / 31) ** 2.2;
      colour[j + 1] = l * (((c >> 5) & 63) / 63) ** 2.2;
      colour[j + 2] = l * ((c & 31) / 31) ** 2.2;
    }
    const triangles = new Uint16Array(m);
    for (let j = 0; j < m; j++) {
      const id = v.getUint16(start, true);
      start += 2;
      if (id >= n) throw Error("草の頂点に誤りがあります");
      triangles[j] = id;
    }
    models.push({ vertex, colour, triangles });
  }
  if (start !== v.byteLength) throw Error("草のデータ長に誤りがあります");
  return models;
}

let ready: Promise<Herb[]> | undefined;
export function loadMeadow() {
  return (ready ??= (async () => {
    const r = await fetch("./street/meadow.bin");
    if (!r.ok || !r.body) throw Error("植生データがありません");
    const buf = await new Response(
      r.body.pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer();
    return readMeadow(buf);
  })().catch(() => []));
}

// Seed variation in world metres so that neighbouring cells agree even as
// the local origin shifts. Motion and shadow share one world-space phase.
export const plantEye = { value: new T.Vector3() };
type Card = boolean | "shrub";
function wind(material: T.Material, card: Card) {
  const old = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () =>
    key + (card === "shrub" ? "-garden" : card ? "-meadow-card" : "-meadow");
  material.onBeforeCompile = (shader, renderer) => {
    old(shader, renderer);
    shader.uniforms.fieldClock = windClock;
    shader.vertexShader =
      "uniform float fieldClock;attribute float flexibility;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
      #include <begin_vertex>
      vec2 base=(modelMatrix*vec4(position,1.)).xz*69.;
      float flow=fieldClock*2.3-dot(base,vec2(.84,.48));
      float bend=flexibility*(.34+sin(flow)*.68+.26*sin(flow*2.1+.55*base.y));
      transformed.xz+=bend*vec2(.85,.54);
    `,
      );
    if (card) {
      // The shadow camera is not the observer. Use the real eye for both
      // passes so an invisible clump cannot leave freestanding dark spots.
      shader.uniforms.plantEye = plantEye;
      shader.vertexShader =
        "uniform vec3 plantEye;varying float leafMix;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          `
        #include <begin_vertex>
        vec3 leafRay=69.*(plantEye-(modelMatrix*vec4(position,1.)).xyz);
        float gap=length(leafRay);
        float alt=leafRay.y/max(gap,.01);
        ${
          card === "shrub"
            ? `// Each shrub has an overhead photograph in the lower atlas row.
          // Only the side views disappear under the observer.
          float cap=1.-step(.5,uv.y);
          // The overhead camera sits 114 m above the observer.
          // Retire distant plants by *horizontal* range in both passes.
          leafMix=(1.-smoothstep(36.,97.,length(leafRay.xz)))*mix(1.-smoothstep(.63,.96,alt),smoothstep(.14,.59,alt),cap);`
            : "leafMix=(1.-smoothstep(18.,79.,gap))*(1.-smoothstep(.48,.87,alt));"
        }
      `,
        );
      shader.fragmentShader =
        "varying float leafMix;\n" +
        shader.fragmentShader.replace(
          "#include <alphatest_fragment>",
          "diffuseColor.a*=leafMix;\n#include <alphatest_fragment>",
        );
    }
  };
}

export function fieldWind(
  mesh: T.Mesh<T.BufferGeometry, T.Material>,
  flex: number[],
  card: Card = false,
) {
  mesh.geometry.setAttribute(
    "flexibility",
    new T.Float32BufferAttribute(flex, 1),
  );
  wind(mesh.material, card);
  const mat = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking });
  wind(mat, card);
  mesh.customDepthMaterial = mat;
  mesh.material.addEventListener("dispose", () => mat.dispose());
}

export class Meadow {
  private points: number[] = [];
  private tint: number[] = [];
  private flexibility: number[] = [];
  private index: number[] = [];
  count = 0;
  private readonly plants: Herb[];
  private readonly budget: number;
  constructor(plants: Herb[], budget: number) {
    this.plants = plants;
    this.budget = budget;
  }
  add(
    x: number,
    z: number,
    y: number,
    height: number,
    seed: number,
    low: boolean,
  ) {
    if (!this.plants.length) return;
    const plant = this.plants[low ? 3 : (seed >>> 5) % 3];
    const { vertex, colour, triangles } = plant;
    if (this.index.length + triangles.length > this.budget * 3) return;
    const i = this.points.length / 3;
    const h = Math.min(low ? 0.39 : 1.12, height);
    const s = Math.sin(seed) * h,
      c = Math.cos(seed) * h;
    const warmth = 0.87 + (seed % 17) * 0.015;
    const gain = 0.87 + ((seed >>> 8) % 89) * 0.006;
    for (let a = 0; a < vertex.length; a += 3) {
      const u = vertex[a],
        v = vertex[a + 1],
        w = vertex[a + 2];
      this.points.push(x + u * c - w * s, y + h * v - 0.016, z + u * s + w * c);
      this.tint.push(
        gain * colour[a] * warmth,
        gain * colour[a + 1],
        gain * colour[a + 2],
      );
      this.flexibility.push(v * v * h * 0.102);
    }
    for (const j of triangles) this.index.push(i + j);
    this.count++;
  }
  mesh(parent: T.Group) {
    if (!this.count) return;
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.points, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(this.tint, 3));
    g.setIndex(this.index);
    g.computeVertexNormals();
    const material = new T.MeshLambertMaterial({
      vertexColors: true,
      side: T.DoubleSide,
    });
    material.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace(
        "#include <normal_fragment_begin>",
        `
      #include <normal_fragment_begin>
      normal=normalize(.51*normal+viewMatrix[1].xyz);
      `,
      );
    };
    const mesh = new T.Mesh(g, material);
    mesh.castShadow = mesh.receiveShadow = true;
    fieldWind(mesh, this.flexibility);
    parent.add(mesh);
  }
}
