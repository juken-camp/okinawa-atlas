import * as T from "three";
import { streetImage } from "./drive-assets.ts";

// At most one candidate per 2 m cell. A cell stores a trunk, never a
// reflection colour. Project the reflected view ray onto that tree at
// fragment time, so the image moves with the eye, not with the pane.
const side = 64;
const tau = Math.PI * 2;
export function treeLookup() {
  const data = new Float32Array(side * side * 4);
  const field = new T.DataTexture(data, side, side, T.RGBAFormat, T.FloatType);
  field.generateMipmaps = false;
  field.minFilter = field.magFilter = T.NearestFilter;
  field.needsUpdate = true;
  const center = new T.Vector2();
  const counter = { value: 0 };
  function reset(x: number, z: number) {
    // Always snap to a cell boundary in the scene. Re-indexing after a
    // turn or a 20 m advance must not shift the sampling grid.
    center.set(2 * Math.round(x * 0.5), 2 * Math.round(z * 0.5));
    data.fill(0);
    counter.value = 0;
    field.needsUpdate = true;
  }
  function place(
    family: 0 | 1 | 2,
    x: number,
    y: number,
    z: number,
    h: number,
    yaw: number,
  ) {
    const dx = x - center.x,
      dz = z - center.y;
    if (
      !(h > 0 && h < 30) ||
      !Number.isFinite(dx + dz + y + yaw) ||
      Math.max(Math.abs(dx), Math.abs(dz)) > side + 8
    )
      return;
    const r = (family === 1 ? 0.94 : 0.595) * h + 2.68;
    const tag =
      256 * (Math.round(h * 64) * 3 + family) +
      (Math.round((yaw * 256) / tau) & 255);
    const x0 = Math.max(0, Math.floor((dx - r + side) * 0.5)),
      x1 = Math.min(side - 1, Math.floor((dx + r + side) * 0.5));
    const z0 = Math.max(0, Math.floor((dz - r + side) * 0.5)),
      z1 = Math.min(side - 1, Math.floor((dz + r + side) * 0.5));
    let wrote = false;
    for (let j = z0; j <= z1; j++)
      for (let i = x0; i <= x1; i++) {
        const px = 2 * i - side + 1,
          pz = 2 * j - side + 1;
        const d = (px - dx) ** 2 + (pz - dz) ** 2;
        if (d > r * r) continue;
        const k = 4 * (i + side * j);
        if (data[k + 3] && (px - data[k]) ** 2 + (pz - data[k + 2]) ** 2 <= d)
          continue;
        data[k] = dx;
        data[k + 1] = y;
        data[k + 2] = dz;
        data[k + 3] = tag;
        wrote = true;
      }
    if (wrote) counter.value++;
  }
  return {
    reset,
    place,
    field,
    center,
    counter,
    get count() {
      return counter.value;
    },
  };
}

export const grove = treeLookup();

export function warmGrove(redraw: () => void) {
  return streetImage("street/reflection-views.webp", "transparent", redraw);
}

export function glassTrees(shader: T.WebGLProgramParametersWithUniforms) {
  Object.assign(shader.uniforms, {
    treeCount: grove.counter,
    planted: { value: grove.field },
    plantedAt: { value: grove.center },
    speciesImages: { value: warmGrove(() => {}) },
  });
  shader.fragmentShader =
    `
    uniform sampler2D planted,speciesImages;
    uniform vec2 plantedAt;
    uniform float treeCount;

    // Four orthographic Blender views per species, shot with the same
    // height normalisation as the colour meshes. The result is for rough
    // architectural glass, not a second live rendering of the street.
    vec3 reflectedPlants(vec3 eye,vec3 ray,float stopAt,vec3 reflected){
      vec3 start=(cameraPosition+vec3(vec4(eye,0.)*viewMatrix))*69.;
      start.xz-=plantedAt;
      vec2 across=ray.xz;
      float reach=length(across);
      if(reach<.5 || ray.y>.74||ray.y<-.59)return reflected;
      across/=reach;
      float lastKey=-1e4;
      for(int i=0;i<7;i++){
        float n=float(i);
        float r=1.55+n*(3.14+n*.29);
        if(r>stopAt*reach+3.8)break;
        vec2 coord=(start.xz+across*r)/128.+.5;
        if(max(abs(coord.x-.5),abs(coord.y-.5))>=.5)continue;
        vec4 anchor=textureLod(planted,coord,0.);
        float key=anchor.x+anchor.z*.705;
        if(anchor.w<1.||key==lastKey)continue;
        lastKey=key;
        vec3 offset=anchor.xyz-start;
        float travel=dot(offset.xz,across)/reach;
        if(travel<.35||travel>min(stopAt,35.))continue;
        float packId=floor(anchor.w/256.);
        float family=mod(packId,3.);
        float height=floor(packId/3.)/64.;
        float span=height*(family==1.?1.88:1.19);
        vec2 local=vec2(dot(offset.xz,vec2(across.y,-across.x)),ray.y*travel-offset.y-.5*height)/span;
        if(max(abs(local.x),abs(local.y))>.475)continue;
        float look=fract(atan(across.x,across.y)*.1591549431-fract(anchor.w/256.))*4.;
        vec2 uv=(local+.5+vec2(floor(look),2.-family))/vec2(4.,3.);
        float lod=clamp(length(eye)*1.72+.021*travel-.27,0.,2.0);
        // The top 384 x 288 pixels of the combined image retain the
        // original tree layout. Clamp vertically before crossing a seam.
        if(textureSize(speciesImages,0).y==1296)
          uv.y=1.-(1.-uv.y)*(288./1296.);
        vec4 front=textureLod(speciesImages,uv,lod);
        vec4 next=textureLod(speciesImages,vec2(fract(uv.x+.25),uv.y),lod);
        vec4 branch=mix(front,next,smoothstep(.24,.76,fract(look)));
        if(branch.a<.04)continue;
        // Keep a broad reflection lobe and let some light through foliage.
        float contrast=.97*(1.-smoothstep(19.,35.,travel));
        vec3 filtered=branch.rgb*vec3(.69,.93,.55)+vec3(.008,.017,.008);
        return mix(reflected,filtered,branch.a*contrast);
      }
      return reflected;
    }
  ` + shader.fragmentShader;
}
