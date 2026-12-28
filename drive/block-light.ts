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

type Result = {
  origin: RoofSamples["origin"];
  bytes: Uint8Array<ArrayBuffer>;
  sitesUsed: number;
};

export function localSky(redraw: () => void) {
  let worker: Worker | undefined, pending: RoofSamples | undefined;
  let busy = false,
    closed = false,
    used = 0;
  function dispose() {
    if (closed) return;
    worker?.terminate();
    worker = undefined;
    pending = undefined;
    closed = true;
    used = 0;
    field.value?.dispose();
    field.value = null;
    centre.value.w = 0;
  }
  function send(data: RoofSamples) {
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
    if (!field.value) {
      const tex = new T.Data3DTexture(data.bytes, size, size, cells);
      tex.minFilter = tex.magFilter = T.LinearFilter;
      tex.generateMipmaps = false;
      field.value = tex;
    } else field.value.image.data = data.bytes;
    field.value.needsUpdate = true;
    const { x, y, z } = data.origin;
    used = data.sitesUsed;
    centre.value.set(x, y, z, used ? 1 : 0);
    redraw();
  }
  function update(x: number, y: number, z: number, sites: SkySite[]) {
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
    const next = roofSamples(x, y, z, sites);
    if (!busy) send(next);
    else pending = next;
  }
  return {
    update,
    dispose,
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
) {
  Object.assign(shader.uniforms, { blockLight: field, blockCentre: centre });
  shader.fragmentShader =
    `
    uniform highp sampler3D blockLight;
    uniform vec4 blockCentre;
    float blockedSky(vec3 viewN, vec3 viewPos){
      if(blockCentre.w<.5)return 0.;
      vec3 n=viewN*mat3(viewMatrix);
      vec3 local=(cameraPosition-vec3(vec4(viewPos,0.)*viewMatrix))*69.-blockCentre.xyz;
      vec3 uv=vec3((local.xz+n.xz*1.36)/${size * pitch}.+.5,
                  ((local.y+${below}.)/${step}.+.5)/${cells}.);
      float edge=max(max(abs(uv.x-.5),abs(uv.y-.5)),abs(uv.z-.5));
      if(edge>=.5)return 0.;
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
