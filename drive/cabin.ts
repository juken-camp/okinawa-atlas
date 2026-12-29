import * as T from "three";
import { shadeModel } from "./block-light.ts";
import type { Part } from "./model-parts.ts";

// GLB-specific offsets from the front and side panes in model metres.
// The body and both wheel axes keep their original normalization.
export const compartments = {
  "street/hatch": {
    width: 1,
    height: 1,
    lift: 0,
    length: 1,
    shift: 0.046,
    pillar: 0.124,
    actor: 1,
  },
  "street/kei": {
    width: 0.935,
    height: 1.05,
    lift: 0.102,
    length: 1.06,
    shift: -0.108,
    pillar: -0.02,
    actor: 0,
  },
  "street/taxi": {
    width: 1.05,
    height: 0.965,
    lift: 0.012,
    length: 1.04,
    shift: -0.096,
    pillar: 0.016,
    actor: 0,
  },
};
export type Fleet = keyof typeof compartments;
export const hasCabin = (name: string): name is Fleet =>
  Object.hasOwn(compartments, name);
type Section = {
  positions: Float32Array;
  colours: Float32Array;
  motion: Uint8Array;
  faces: Uint16Array;
};

export function readCabins(raw: ArrayBuffer) {
  const data = new DataView(raw);
  if (
    raw.byteLength < 16 ||
    raw.byteLength > 90000 ||
    data.getUint32(0) !== 0x43414231
  )
    throw Error("車内データの形式が違います");
  let offset = 4;
  const read = (): Section => {
    const vertices = data.getUint16(offset, true),
      triangles = data.getUint16(offset + 2, true);
    offset += 4;
    if (
      !vertices ||
      !triangles ||
      offset + 10 * vertices + 6 * triangles > raw.byteLength
    )
      throw Error("車内データの長さが不正です");
    const positions = new Float32Array(3 * vertices),
      colours = new Float32Array(3 * vertices),
      motion = new Uint8Array(vertices);
    for (let i = 0; i < vertices; i++) {
      for (let j = 0; j < 3; j++) {
        const coord = data.getInt16(offset + j * 2, true);
        if (Math.abs(coord) > 1600) throw Error("車内の寸法が不正です");
        positions[3 * i + j] = coord / 1000;
        colours[3 * i + j] = (data.getUint8(offset + 6 + j) / 255) ** 2.2;
      }
      motion[i] = data.getUint8(offset + 9);
      offset += 10;
    }
    const faces = new Uint16Array(3 * triangles);
    for (let i = 0; i < faces.length; i++) {
      faces[i] = data.getUint16(offset, true);
      if (faces[i] >= vertices) throw Error("車内の面番号が不正です");
      offset += 2;
    }
    return { positions, colours, faces, motion };
  };
  const seats = read(),
    drivers = [read(), read()];
  if (offset !== raw.byteLength) throw Error("車内データの末尾が不正です");
  return { seats, drivers };
}

export type Interior = ReturnType<typeof readCabins>;
export const cabinView = { drivers: 0, parked: 0 };
export const cabinReady = { value: false };
let source: Promise<Interior | undefined> | undefined;
export function loadCabins() {
  // This request is optional, is scoped to the player iframe and is
  // independent of preparing(). Compiling the first frame can take much
  // longer than the actual transfer; never race it against a paint timer.
  return (source ??= fetch("./street/cabins.bin")
    .then(async (response) => {
      if (!response.ok || !response.body)
        throw Error("車内データを取得できません");
      const raw = await new Response(
        response.body.pipeThrough(new DecompressionStream("gzip")),
      ).arrayBuffer();
      const data = readCabins(raw);
      cabinReady.value = true;
      return data;
    })
    .catch(() => undefined));
}

function upholstery() {
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.91,
    envMapIntensity: 0.35,
  });
  material.name = "Upholstery";
  // A single instance property controls the rim, wrists and head. Three
  // already keeps the colour stream aligned during view compaction.
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      `
    attribute float motion;
    vec3 swivel(vec3 p,float w,vec3 axis,vec3 origin){
      p-=origin;
      float c=cos(w);
      return origin+c*p+sin(w)*cross(axis,p)+axis*dot(axis,p)*(1.-c);
    }
    ` +
      shader.vertexShader
        .replace(
          "#include <color_vertex>",
          `
        vColor.rgb = color;
        float steer = 0.;
        #ifdef USE_INSTANCING_COLOR
          steer = instanceColor.r;
        #endif
        float weight=motion>1.?clamp((motion-2.)/94.,0.,1.):motion;
        vec3 turnAxis=vec3(0.,-.406737,-.913545);
        vec3 centre=vec3(.335,.878,-.565);
        float rotation=-steer*weight;
        if(motion>0.&&motion!=1.&&position.y>1.028){
          turnAxis=vec3(0.,1.,0.);
          centre=vec3(.335,1.044,-.096);
          rotation=steer*.21*smoothstep(1.03,1.18,position.y);
        }
      `,
        )
        .replace(
          "#include <begin_vertex>",
          `
        #include <begin_vertex>
        if(rotation!=0.) transformed=swivel(transformed,rotation,turnAxis,centre);
      `,
        )
        .replace(
          "#include <beginnormal_vertex>",
          `
        #include <beginnormal_vertex>
        if(rotation!=0.) objectNormal=swivel(objectNormal,rotation,turnAxis,vec3(0.));
      `,
        );
  };
  shadeModel(material);
  return material;
}

const batches = new Map<
  number,
  T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>
>();
function interiorModel(index: number, data: Interior) {
  const cached = batches.get(index);
  if (cached) return cached;
  const shell = data.seats,
    driver = data.drivers[index];
  const g = new T.BufferGeometry();
  const xyz = driver
    ? new Float32Array([...shell.positions, ...driver.positions])
    : shell.positions;
  const colours = driver
    ? new Float32Array([...shell.colours, ...driver.colours])
    : shell.colours;
  const motion = driver
    ? new Uint8Array([...shell.motion, ...driver.motion])
    : shell.motion;
  const faces = driver
    ? new Uint16Array([
        ...shell.faces,
        ...driver.faces.map((n) => n + shell.motion.length),
      ])
    : shell.faces;
  g.setAttribute("position", new T.BufferAttribute(xyz, 3));
  g.setAttribute("color", new T.BufferAttribute(colours, 3));
  g.setAttribute("motion", new T.BufferAttribute(motion, 1));
  g.setIndex(new T.BufferAttribute(faces, 1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const mesh = new T.Mesh(g, upholstery());
  batches.set(index, mesh);
  return mesh;
}

// Only omit the interior once even the nearest car in a batch is tiny.
// Its glass becomes opaque at distance so the occupants do not pop in.
export function cabinPart(
  name: Fleet,
  glass: Part,
  parked: boolean,
  data: Interior,
): Part {
  const { width, height, lift, length, shift, actor } = compartments[name];
  const base = glass.base
    .clone()
    .multiply(glass.mesh.matrixWorld.clone().invert())
    .multiply(
      new T.Matrix4()
        .makeScale(width, height, length)
        .setPosition(0, lift, shift),
    );
  return {
    base,
    mesh: interiorModel(parked ? -1 : actor, data),
    lod(inst) {
      inst.castShadow = false;
      // Precompile even an empty group with the steering channel enabled.
      inst.setColorAt(0, new T.Color(0, 0, 0));
      let tiny = false;
      inst.userData.projectedSize = (pixels: number) => {
        tiny = pixels < 21;
      };
      // The seat geometry is shared. Change the draw range only for this
      // instance group. Setting visible=false would skip future traversal.
      inst.onBeforeRender = () => {
        if (tiny) inst.geometry.setDrawRange(0, 0);
      };
      inst.onAfterRender = () => {
        if (!tiny) {
          if (parked) cabinView.parked += inst.count;
          else cabinView.drivers += inst.count;
        }
        inst.geometry.setDrawRange(0, Infinity);
      };
    },
  };
}
