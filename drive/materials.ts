import { soilAliases, soilBindings } from "./atlas-bindings.ts";
import { streetImage } from "./drive-assets";
import * as T from "three";
import { windClock } from "./breeze";
import { lagoonNormals } from "./island-surface";
import { terrainSwatches, soilSwatches } from "./ground-atlas";
export const groundTexture = (redraw: () => void) =>
  terrainSwatches("ground.webp", 0x9a9d9b, redraw);
export const swatch = `
uniform highp sampler2DArray terrainDetail;
vec3 swatch(vec2 p,vec2 quadrant){
 return soilSample(terrainDetail,p,quadrant);
}
`;

// Keep the new grade/material maps independent of the route ribbon. Only
// one colour + one XY-normal/roughness sampler for all four types of land.
export function soilTextures(redraw: () => void) {
  const field = streetImage(
    "street/island-field.webp",
    "#808080",
    redraw,
    false,
  );
  field.wrapS = field.wrapT = T.RepeatWrapping;
  field.anisotropy = 1;
  return {
    windTime: windClock,
    islandField: { value: field },
    ...soilBindings(
      soilSwatches(redraw),
      terrainSwatches("street/soil-normal.webp", 0x8080d2, redraw),
    ),
  };
}

export const soilSamples = soilAliases + `
uniform highp sampler2DArray soilColour,soilNormal;
uniform sampler2D islandField;
uniform float windTime;
uniform float wet;
// Shared GLSL interface. Include this before swatch. The street details
// and portal materials on the roads branch also call this directly.
vec3 soilSample(highp sampler2DArray atlas,vec2 coords,vec2 tile){
  return texture(atlas,vec3(coords,tile.x+2.*tile.y)).rgb;
}
// Each slice is a single scanned surface. Accumulate only active slices,
// using gradients computed outside the divergent tests (also on mobile).
// Neutralize each XY pair *before* mixing: the pale aggregate uses 184,
// not 128, for an untilted normal.
void soilLayer(float layer,float weight,vec2 neutral,
               vec2 t,vec2 du,vec2 dv,inout vec3 dye,inout vec3 facets,inout vec3 broad){
  if(weight<=0.)return;
  vec3 uvw=vec3(t,layer);
  dye+=weight*textureGrad(soilColour,uvw,du,dv).rgb;
  vec3 detail=textureGrad(soilNormal,uvw,du,dv).rgb;
  facets+=weight*vec3(detail.xy-neutral,detail.z);
  broad+=weight*textureGrad(soilColour,vec3(t.yx*.25,layer),du.yx*.25,dv.yx*.25).rgb;
}
`;

export const soilResponse = `
      // Preserve the variation in real aerial colours at neighbourhood
      // scale. At walking range blend that with scanned microstructure.
      // The map is split on multiples of 8832 m, each UV period divides it.
      float openLand=activity*(1.-max(asphalt,boundary));
      float wildWeight=max(max(wood,max(grass,field.b)),growBed*edgeCover);
      float vegetation=openLand*smoothstep(.14,.69,wildWeight);
      float loose=openLand*max(field.a,smoothstep(.035,.096,gsi.r-gsi.b)*gsi.a);
      loose=max(loose,growBed*openLand);
      float undergrowth=max(wood,field.b);
      // Even faint colour variation in a JPEG used to trigger a full
      // concrete-to-gravel change. Keep changes in the normal, albedo
      // and roughness continuous, including at a three-material edge.
      float dirt=mix(smoothstep(.14,.94,loose),aggregate,strand);
      float scrub=smoothstep(.08,.88,undergrowth);
      float turfMix=smoothstep(.05,.85,vegetation)*(1.-strand);
      // Break up the soil swatch without shifting parcel boundaries.
      // Both frequencies are continuous at x/z district boundaries.
      // A single large-scale warp left a 5.52 m lattice visible on
      // open land. A second, band-limited 2D phase offsets each patch.
      // This reads the stationary slope channels, never the wave clock.
      // One texel at mip 3 covers 5.75 m and 48 periods fit a district.
      // Move the sampled grains, not the edges of mapped lots or roads.
      vec2 phase=textureLod(islandField,zone*.375,3.).rg-.5;
      vec2 t=ground/5.52+vec2(.52,-.29)*fieldNoise+mat2(.8,.6,-.6,.8)*phase*vec2(3.64,4.08);
      vec2 du=dFdx(t),dv=dFdy(t);
      vec3 worn=vec3(0.),bump=vec3(0.),macro=vec3(0.);
      soilLayer(0.,turfMix*(1.-scrub),vec2(.499),t,du,dv,worn,bump,macro);
      soilLayer(1.,turfMix*scrub,vec2(.522),t,du,dv,worn,bump,macro);
      soilLayer(2.,(1.-turfMix)*(1.-dirt),vec2(.5),t,du,dv,worn,bump,macro);
      soilLayer(3.,(1.-turfMix)*dirt,vec2(.721,.719),t,du,dv,worn,bump,macro);
      // Worn concrete has darker occluded areas than pale Okinawan
      // aggregate. Tint the wear, keeping the mix in linear colour space.
      vec3 paving=vec3(dot(worn,vec3(.29,.55,.16)))*vec3(1.63,1.64,1.66);
      vec3 grit=mix(paving,worn*vec3(.94,.97,1.04),loose);
      grit*=mix(vec3(1.),vec3(.82,.55,.39),growBed);
      vec3 naturalBed=mix(grit,worn*vec3(.61,.87,.56),vegetation);
      float nearGround=1.-smoothstep(28.,147.,depth);
      float coverStrength=openLand*(.36+.42*nearGround);
      vec3 stain=naturalBed*(.71+min(macro.g*1.9,.48));
      colour=mix(colour,mix(colour*.59+.49*stain,stain,.63),coverStrength);
      // Ground projections must not transplant stale cars onto parking
      // stripes, or cover the canopy in a second layer of recorded leaves.
      colour*=1.-.13*wood;
      colour*=1.-wet*(.22+.13*openLand);
`;
export const soilNormals = `
      #include <normal_fragment_begin>
      float finishStrength=max(openLand,strand);
      vec2 facets=bump.rg*mix(mix(.85,1.37,vegetation),.71+1.72*stoneMask,strand);
      normal=normalize(normal+(viewMatrix[0].xyz*facets.x-viewMatrix[2].xyz*facets.y)*finishStrength*nearGround);
      roughnessFactor=mix(.85,clamp(bump.b,.58,1.),finishStrength);
      roughnessFactor=mix(roughnessFactor,.37,wet*(1.-.7*wildWeight));
      roughnessFactor=mix(roughnessFactor,.32,damp*strand);
      ${lagoonNormals}
`;
