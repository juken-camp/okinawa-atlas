import { galleryPanelDepth, galleryPostInset } from "./gallery-plan.ts";
import type { elevation } from "./elevations.ts";

type Vertex = (
  u: number,
  h: number,
  d: number,
  tex: number,
  v: number,
  part: number,
  tone: number,
) => void;

// Work along the building edge (u), from its *upper* slab face (h)
// and outwards (d). Shared by the eye and the actual scene shadow pass.
// No point projects any further than the balcony in the source mesh.
export function gallery(
  w: number,
  wall: ReturnType<typeof elevation>,
  kind: number,
  seed: number,
  emit: Vertex,
) {
  const D = wall.projection,
    x = wall.piers ? 0.18 : 0.037,
    end = w - x;
  const plaster = kind === 2 ? -47 : -46;
  const rail = kind === 3,
    y = rail ? 0.67 : kind === 2 ? 0.842 : 0.992;
  const z = galleryPanelDepth(D);
  const offset = (seed % 317) * 0.121;
  // Use metres for texture coordinates, independent of the world origin.
  function face(
    a: number,
    b: number,
    c: number,
    d: number,
    low: number,
    high: number,
    part: number,
    tone: number,
  ) {
    const len = Math.hypot(b - a, d - c);
    for (const t of [0, 1, 2, 0, 2, 3]) {
      const atEnd = t === 1 || t === 2,
        top = t > 1;
      emit(
        atEnd ? b : a,
        top ? high : low,
        atEnd ? d : c,
        offset + (atEnd ? len : 0),
        top ? 1 : 0,
        part,
        tone,
      );
    }
  }
  function lid(
    a: number,
    b: number,
    front: number,
    back: number,
    h: number,
    tone: number,
  ) {
    for (const t of [0, 1, 2, 0, 2, 3]) {
      const u = t === 1 || t === 2 ? b : a,
        k = t > 1 ? front : back;
      emit(u, h, k, u + offset, k, -48, tone);
    }
  }
  // The previous sunshade was open on top. Give the balcony a walkable
  // surface and side returns, including when seen from a higher camera.
  lid(0, w, D, 0, 0, 0.62);
  face(x, end, z, z, 0, y, plaster, 1);
  if (!wall.piers) {
    face(x, x, 0, z, 0, y, plaster, 0.87);
    face(end, end, z, 0, 0, y, plaster, 0.87);
  }
  // Sloped effect of the overhanging coping and a separately lit lip.
  lid(x, end, D, z - 0.097, y, 1);
  face(x, end, D, D, y - 0.041, y, -48, 0.94);
  if (kind === 1) return;
  const h = 1.06;
  // On open rails the gap is real (including in shadow). Attach the
  // posts to the floor below rather than overlaying the window texture.
  // Reserve two panel pairs when both end returns are also visible.
  const pieces = Math.min(
    wall.piers ? 11 : 9,
    Math.max(2, Math.ceil(w / (rail ? 1.98 : 2.61))),
  );
  const post = z - galleryPostInset;
  for (let i = 0; i <= pieces; i++) {
    const u = x + 0.029 + ((end - x - 0.058) * i) / pieces;
    face(u - 0.025, u + 0.025, post, post, y, h, -49, 0.59);
  }
  face(x, end, z, z, h - 0.058, h, -49, 1);
  lid(x, end, z, z - 0.068, h - 0.058, 0.34);
  if (!wall.piers) {
    face(x, x, 0, z, h - 0.058, h, -49, 1);
    face(end, end, z, 0, h - 0.058, h, -49, 1);
  }
}

// Reuse the existing concrete, mineral and rain uniforms. A low-frequency
// salt wash and vertical leaks stay stable as the eye turns or the sky moves.
export const galleryShader = /*glsl*/ `
 if(facade.z < -45.5) {
    vec2 p=facade.xy;
    float edge=1.-smoothstep(.012,.056+fwidth(p.y),1.-p.y);
    float dirt=texture2D(concrete,p*vec2(1.62,.086)).r;
    float streak=1.-smoothstep(.048,.232,.75*dirt+.25*aging.r);
    vec3 enamel=vec3(.90,.89,.84)*clamp(.72+aging.r,.59,1.17);
    if(facade.z < -48.5){
       enamel=vec3(.22,.236,.252);
       roofGloss=.71;
    }else if(facade.z > -47.5) {
       if(facade.z < -46.5) {
          // Small fired tiles. Filter the mortar to its average reflectance
          // when the tile is too small to resolve in motion.
          vec2 tile=p*vec2(8.5,8.);
          vec2 joint=abs(fract(tile+.5)-.5);
          vec2 fw=max(vec2(.001),fwidth(tile));
          vec2 wire=1.-smoothstep(vec2(.012),.045+fw,joint);
          float visible=1.-smoothstep(.15,.64,max(fw.x,fw.y));
          float shade=fract(dot(floor(tile),vec2(.342,.793)));
          vec3 brick=mix(vec3(.47,.245,.149),vec3(.64,.43,.29),aging.r);
          enamel=mix(brick*(1.+(shade-.5)*.17*visible),vec3(.41,.351,.282),
            mix(.062,.66*max(wire.x,wire.y),visible));
          roofGloss=.22;
       }
       enamel*=1.-.21*edge;
       enamel*=.73+.27*smoothstep(.0,.217,p.y);
       enamel*=vec3(1.)-vec3(.25,.33,.38)*streak*(.35+.65*p.y);
       float seam=1.-smoothstep(.011,.027+fwidth(p.x),abs(fract(p.x*.382+.5)-.5));
       enamel*=1.-.12*seam*(1.-smoothstep(.048,.27,fwidth(p.x)));
    }
    diffuseColor.rgb*=enamel*(1.-.25*rainGloss);
 }else `;
