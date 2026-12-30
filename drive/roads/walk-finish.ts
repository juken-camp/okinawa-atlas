import { RepeatWrapping } from "three";
import { streetImage } from "../drive-assets";

// One cached copy for the route, the raised footways and the walk
// continuing past a route endpoint. ARM and normal are linear data.
export function streetTile(redraw: () => void) {
  return (name: string, col: string, linear = false) => {
    const t = streetImage("kokusai/" + name + ".webp", col, redraw, !linear);
    t.wrapS = t.wrapT = RepeatWrapping;
    return t;
  };
}

export function pavingTiles(redraw: () => void) {
  const ground = streetTile(redraw);
  return {
    stone: { value: ground("concrete_pavementDiffuse", "#bbbbba") },
    slabs: { value: ground("concrete_pavementnor_gl", "#8080ff", true) },
    pores: { value: ground("concrete_pavementarm", "#ffe300", true) },
  };
}

export { pavingStones } from "./blocks.ts";

// UV.y separates the independent pavement on the fill from the
// different poured finish of a bridge. The latter keeps its saw cuts.
// dFdx(-vViewPosition) and dFdy are in view space. Reconstruct the axis
// toward the outer verge even where the chain runs toward the camera.
export const walkFinish = `
 vec3 pathBump=vec3(0.);
 float pathAO=1.;
 bool pathBed=kerbUV.y>15.5;
 if(pathBed) {
    // Slab band 16 carries the mapped bank path. Wider offsets mark
    // side walks: 24 ordinary, 32 concrete, 40 asphalt, 48 paving stones.
    float band=floor((kerbUV.y+.1)*.125)*8.;
    float inset=kerbUV.y-band;
    vec2 pathUV=vec2(inset-1.,kerbUV.x)/1.8;
    vec3 poresARM=texture2D(pores,pathUV).rgb;
    vec3 slab=texture2D(slabs,pathUV).xyz*2.-1.;
    vec2 sx=dFdx(pathUV),sy=dFdy(pathUV);
    vec3 x=dFdx(-vViewPosition),y=dFdy(-vViewPosition);
    vec3 u=x*sy.y-y*sx.y,v=y*sx.x-x*sy.x;
    float scale=max(dot(u,u),dot(v,v));
    float orient=sign(sx.x*sy.y-sy.x*sx.y);
    pathBump=(slab.x*u+slab.y*v)*orient*inversesqrt(max(1e-22,scale))
               *.56*(1.-.45*wet)/max(.3,slab.z);
    pathAO=poresARM.r;
    diffuseColor.rgb=texture2D(stone,pathUV).rgb*vec3(1.12,1.18,1.21)*(1.-.308*wet);
    roughnessFactor=mix(poresARM.g,.52,wet);
    if(band>23.5){
       float dark=1.-smoothstep(.0,.25,inset);
       float fine=1.-smoothstep(.005,.022,max(px.x,px.y));
       float aggregate=(granular(floor(kerbUV*98.))-.5)*fine;
       if(band>47.5){
          vec4 block=paverFinish(vec2(inset,kerbUV.x),px.yx);
          diffuseColor.rgb=mix(vec3(.329,.284,.228)*(1.-.308*wet),diffuseColor.rgb,.11)*block.x;
          roughnessFactor=mix(block.y,.52,wet);
          pathBump=pathBump*.14+(block.z*u+block.w*v)*orient*inversesqrt(max(1e-22,scale))
                   *.56*(1.-.45*wet);
          pathAO=mix(1.,pathAO,.15);
       }else if(band>39.5){
          float grain=poresARM.g-.55;
          diffuseColor.rgb=vec3(.105,.102,.097)*(.94+.26*grain+.43*aggregate)*(1.-.32*wet);
          roughnessFactor=mix(.86+.14*aggregate,.54,wet);
          pathBump*=.15;
       }else if(band>31.5){
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.35,.343,.324)*(1.-.27*wet),.59)*(1.+.19*aggregate);
          pathBump*=.45;
       }
       diffuseColor.rgb*=1.-.23*dark;
       pathAO*=1.-.29*dark;
    }
 }
`;
