import { structure } from "./structure-use.ts";
import * as T from "three";
import { streetImage } from "./drive-assets";

// An off-screen height field shared by windows, car glass and rain.
// No render target, scene copy or full-screen postprocessing.
const field = { value: null as T.CanvasTexture | null };
const center = { value: new T.Vector3() };
const extent = 208;
type Site = { ring: T.Vector2[]; b: number[]; y: number };
export function bakeSkyline(
  ox: number,
  oz: number,
  level: number,
  sites: Site[],
) {
  if (!field.value) {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const tex = new T.CanvasTexture(c);
    tex.flipY = false;
    tex.generateMipmaps = false;
    tex.minFilter = tex.magFilter = T.NearestFilter;
    field.value = tex;
  }
  center.value.set(ox, Math.round(level), oz);
  const ctx = (field.value.image as HTMLCanvasElement).getContext("2d")!;
  const scale = 256 / extent;
  ctx.setTransform(scale, 0, 0, scale, 128, 128);
  ctx.clearRect(-104, -104, 208, 208);
  for (const { ring, b, y } of sites) {
    const top = Math.round(y - center.value.y + 96);
    const floor = Math.round(y - (structure(b)?.height??b[0]) - center.value.y + 96);
    const tint = (Math.imul(b[1], 733) ^ Math.imul(b[2], 371)) & 255;
    ctx.fillStyle = "rgb(" + top + "," + floor + "," + tint + ")";
    ctx.beginPath();
    for (const p of ring) ctx.lineTo(p.x, p.y);
    ctx.closePath();
    ctx.fill();
  }
  field.value.needsUpdate = true;
}

export function reflections(
  s: T.WebGLProgramParametersWithUniforms,
  refresh: () => void,
) {
  Object.assign(s.uniforms, {
    skyline: field,
    skylineCenter: center,
    reflectionWall: { value: streetImage("facades.webp", "#e6dfd1", refresh) },
  });
  // Direction is in world space. The XZ projection estimates façade texture
  // phase; it does not recover the original window, a moving object or a tree.
  s.fragmentShader =
    `
 uniform sampler2D skyline,reflectionWall;
 uniform vec3 skylineCenter;
 vec3 traceBuildings(vec3 viewPos,vec3 dir,vec3 background,out float depthM){
  depthM=1e4;
  vec3 origin=(cameraPosition-vec3(vec4(viewPos,0.)*viewMatrix))*69.-skylineCenter;
  vec3 hit=vec3(0.);
  float visibility=0.;
  for(int n=0;n<8;n++){
    float distanceM=2.5+float(n)*2.3+float(n*n)*.91;
    vec3 p=origin+dir*distanceM;
    vec2 coord=p.xz/${extent}.+.5;
    if(max(abs(coord.x-.5),abs(coord.y-.5))>=.49) break;
    vec4 sampleRoof=textureLod(skyline,coord,0.);
    vec2 levels=sampleRoof.rg*255.-96.;
    if(sampleRoof.a>.57 && p.y<levels.x && p.y>levels.y-.35){
      depthM=distanceM;
      hit=vec3((p.x+p.z+skylineCenter.x+skylineCenter.z)/9.,(p.y-levels.y)/6.8,sampleRoof.b);
      visibility=(1.-smoothstep(29.,70.,distanceM))*smoothstep(0.,1.2,levels.x-p.y);
      break;
    }
  }
  vec2 tile=floor(fract(hit.z*vec2(9.1,17.67))*2.);
  vec3 building=textureLod(reflectionWall,tile*.5+.01+.48*fract(hit.xy),3.4).rgb;
  return mix(background,building*.79+vec3(.027,.036,.048),visibility*.88);
 }
 vec3 cityReflection(vec3 viewPos,vec3 dir,vec3 background){
  float depthM;
  return traceBuildings(viewPos,dir,background,depthM);
 }
 ` + s.fragmentShader;
}
