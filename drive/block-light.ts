import { streetMeter } from "./sky-meter.ts";
import { type Haze, hazeAt } from "./district-haze.ts";
import type { RoomShell } from "./window-wash.ts";
import { evening } from "./day-cycle.ts";
import {
  volumeDepth,
  spillCells,
  type Porch,
  type LightingSamples,
} from "./porch-light.ts";
import * as T from "three";
import {
  roofSamples,
  size,
  pitch,
  cells,
  step,
  below,
  type SkySite,
  type RoofSamples,
} from "./sky-exposure.ts";

// One city is active per player frame, as for the reflection skyline.
const field = { value: null as T.Data3DTexture | null };
const centre = { value: new T.Vector4(0, 0, 0, 0) };

let district: Haze | undefined;
export function skyGlow(x: number, z: number) {
  return hazeAt(district, x, z);
}

const meterEye = new T.Vector3();
export function shadeFromHere(p: T.Vector3, dir: T.Vector3, sun: T.Vector3) {
  const data = field.value?.image.data;
  if (!(data instanceof Uint8Array) || centre.value.w < 0.5) return 0;
  return streetMeter(data, centre.value, meterEye.copy(p).multiplyScalar(69), dir, sun);
}

type Result = {
  haze?: Haze;
  origin: RoofSamples["origin"];
  bytes: Uint8Array<ArrayBuffer>;
  sitesUsed: number;
  lamps: number;
};

export function localSky(redraw: () => void) {
  let worker: Worker | undefined, pending: LightingSamples | undefined;
  let busy = false,
    lamps = 0,
    closed = false,
    used = 0;
  // Keep only the last set of references, never a second roof volume.
  // A preset change should refresh the probes, not re-tile a whole city.
  let afterDark = false;
  let latest: Parameters<typeof update> | undefined;
  function dispose() {
    if (closed) return;
    worker?.terminate();
    worker = undefined;
    pending = undefined;
    closed = true;
    latest = undefined;
    used = 0;
    lamps = 0;
    field.value?.dispose();
    field.value = null;
    centre.value.w = 0;
    district = undefined;
  }
  function send(data: LightingSamples) {
    busy = true;
    try {
      worker!.postMessage(data, [data.heights.buffer]);
    } catch {
      dispose();
    }
  }
  function receive({ data }: { data: Result }) {
    if (closed) return;
    busy = false;
    // A seek or a route switch may already have queued a newer district.
    // Keep displaying the last valid field until its replacement arrives.
    if (pending) {
      const next = pending;
      pending = undefined;
      send(next);
      return;
    }
    const depth = data.bytes.length / (size * size * 4);
    if (!field.value || field.value.image.depth !== depth) {
      field.value?.dispose();
      const tex = new T.Data3DTexture(data.bytes, size, size, depth);
      tex.minFilter = tex.magFilter = T.LinearFilter;
      tex.generateMipmaps = false;
      field.value = tex;
    } else field.value.image.data = data.bytes;
    field.value.needsUpdate = true;
    const { x, y, z } = data.origin;
    used = data.sitesUsed;
    lamps = data.lamps;
    district = data.haze;
    centre.value.set(x, y, z, used ? (depth === volumeDepth ? 2 : 1) : 0);
    redraw();
  }
  function update(
    x: number,
    y: number,
    z: number,
    sites: SkySite[],
    doors: Porch[],
    buildings: RoomShell[],
  ) {
    if (closed) return;
    if (!worker) {
      if (!sites.length) return;
      try {
        worker = new Worker(new URL("./exposure.worker.ts", import.meta.url), {
          type: "module",
        });
        worker.onmessage = receive;
        worker.onerror = (event) => {
          event.preventDefault();
          dispose();
          redraw();
        };
      } catch {
        dispose();
        return;
      }
    }
    latest = [x, y, z, sites, doors, buildings];
    afterDark = evening.value > 0;
    const next: LightingSamples = {
      ...roofSamples(x, y, z, sites),
      doors: afterDark ? doors : [],
      windows: afterDark ? { x, z, buildings } : undefined,
    };
    if (!busy) send(next);
    else pending = next;
  }
  return {
    update,
    refresh() {
      const next = evening.value > 0;
      if (latest && afterDark !== next) update(...latest);
    },
    dispose,
    get lamps() {
      return busy ? 0 : lamps;
    },
    get sites() {
      return busy ? 0 : used;
    },
  };
}

// Interpolate the visibility of the sky above nearby roofs in world space.
// Only the indirect light changes. The sun, lamps and lit windows keep
// their actual radiance. Opaque walls bounce a little warm diffuse light.
export function receiveBlockLight(
  shader: T.WebGLProgramParametersWithUniforms,
  facade = false,
) {
  Object.assign(shader.uniforms, {
    blockLight: field,
    blockCentre: centre,
    blockEvening: evening,
  });
  shader.fragmentShader =
    `
    uniform highp sampler3D blockLight;
    uniform vec4 blockCentre;
    uniform float blockEvening;
    float blockedSky(vec3 viewN, vec3 viewPos){
      if(blockCentre.w<.5)return 0.;
      vec3 n=viewN*mat3(viewMatrix);
      vec3 local=(cameraPosition-vec3(vec4(viewPos,0.)*viewMatrix))*69.-blockCentre.xyz;
      vec3 uv=vec3((local.xz+n.xz*1.36)/${size * pitch}.+.5,
                  ((local.y+${below}.)/${step}.+.5)/${cells}.);
      float edge=max(max(abs(uv.x-.5),abs(uv.y-.5)),abs(uv.z-.5));
      if(edge>=.5)return 0.;
      uv.z=clamp(uv.z*${cells}.,.5,${cells}. - .5)/(blockCentre.w>1.5?${volumeDepth}.:${cells}.);
      vec4 cover=textureLod(blockLight,uv,0.);
      vec4 weights=max(vec4(n.x,n.z,-n.x,-n.z),0.)+.25*abs(n.y);
      float blocked=dot(weights,cover)/max(dot(weights,vec4(1.)),.001);
      return blocked*(1.-smoothstep(.34,.50,edge));
    }
  ` +
    shader.fragmentShader.replace(
      "#include <aomap_fragment>",
      `
    #include <aomap_fragment>
    float shelter=blockedSky(nonPerturbedNormal,vViewPosition);
    reflectedLight.indirectDiffuse*=vec3(1.)-vec3(.45,.51,.55)*shelter;
    reflectedLight.indirectSpecular*=1.-.64*shelter;
    if(blockEvening>0. && blockCentre.w>1.5){
      vec3 wallN=nonPerturbedNormal*mat3(viewMatrix);
      vec3 roomPosition=(cameraPosition-vec3(vec4(vViewPosition,0.)*viewMatrix))*69.-blockCentre.xyz;
      vec3 roomUv=vec3((roomPosition.xz+wallN.xz*.54)/${size * pitch}.+.5,(roomPosition.y+${below}.)/${step}.+.5);
      float outside=max(abs(roomUv.x-.5),abs(roomUv.y-.5));
      float weight=(1.-smoothstep(.36,.485,outside))*
        smoothstep(.0,1.3,roomUv.z)*(1.-smoothstep(${spillCells - 1}. - .44,${spillCells}.,roomUv.z));
      if(weight>.001){
        roomUv.z=(clamp(roomUv.z,.5,${spillCells}. - .5)+${cells}.)/${volumeDepth}.;
        vec4 incident=textureLod(blockLight,roomUv,0.);
        vec3 power=incident.r*vec3(1.25,.635,.272)+incident.g*vec3(.84,.952,1.1);
        power*=weight*blockEvening;
        // Rooms emit outward. A 3 m voxel cannot distinguish the edge
        // of a balcony from a window behind it. Keep only bounced
        // radiance on vertical building surfaces, never on people.
        ${facade ? "power*=.155+.845*max(wallN.y,0.);" : ""}
        vec2 direction=(incident.ba*255.-128.)/127.;
        // A wall must not be lit by its own outgoing field. Under an
        // opening a horizontal sill still sees most of the lower cone.
        float front=dot(wallN.xz,direction)+.62*wallN.y;
        float response=.036+.964*clamp(front,0.,1.);
        reflectedLight.indirectDiffuse+=diffuseColor.rgb*power*response*1.36;
        #ifdef STANDARD
          vec3 R=reflect(-normalize(vViewPosition),normal)*mat3(viewMatrix);
          float specLobe=clamp(dot(R.xz,direction)+.22*R.y,0.,1.);
          float shine=specLobe*specLobe*(1.04-material.roughness);
          reflectedLight.indirectSpecular+=material.specularColor*power*shine*(.16+1.22*response);
        #endif
      }
    }
  `,
    );
}

// glTF parts (including front and rear wheels) can share one material.
// Chain after the paint/glazing shader so custom reflections stay intact.
const patched = new WeakSet<T.MeshStandardMaterial>();
export function shadeModel(m: T.MeshStandardMaterial) {
  if (patched.has(m)) return;
  patched.add(m);
  const key = m.customProgramCacheKey();
  const previous = m.onBeforeCompile.bind(m);
  m.customProgramCacheKey = () => key + "/skylight";
  m.onBeforeCompile = (shader, renderer) => {
    previous(shader, renderer);
    receiveBlockLight(shader);
  };
}
