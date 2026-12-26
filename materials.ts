import { streetImage } from "./drive-assets";
import * as T from "three";
let terrain: T.Texture | undefined;
export function groundTexture(redraw: () => void) {
  if (!terrain) {
    terrain = streetImage("ground.webp", "#9a9d9b", redraw, false);
    terrain.anisotropy = 4;
  }
  return terrain;
}
// Keep the sample away from adjacent swatches, even at a shallow angle.
export const swatch = `
uniform sampler2D terrainDetail;
vec3 swatch(vec2 p,vec2 quadrant){
 vec2 uv=.009+.482*fract(p)+quadrant*.5;
 return textureGrad(terrainDetail,uv,.482*dFdx(p),.482*dFdy(p)).rgb;
}
`;

// Keep the new grade/material maps independent of the route ribbon. Only
// one colour + one XY-normal/roughness sampler for all four types of land.
export function soilTextures(redraw: () => void) {
  return {
    soilColour: { value: streetImage("street/soil.webp", "#817d6a", redraw) },
    soilNormal: {
      value: streetImage("street/soil-normal.webp", "#8080d2", redraw, false),
    },
  };
}

export const soilSamples = `
uniform sampler2D soilColour,soilNormal;
uniform float wet;
vec3 soilSample(sampler2D atlas,vec2 coords,vec2 tile){
  return textureGrad(atlas,tile*.5+.004+.492*fract(coords),.492*dFdx(coords),.492*dFdy(coords)).rgb;
}
`;

export const soilResponse = `
      // Preserve the variation in real aerial colours at neighbourhood
      // scale. At walking range blend that with scanned microstructure.
      // The map is split on multiples of 8832 m, each UV period divides it.
      float openLand=activity*(1.-max(asphalt,boundary));
      float wildWeight=max(wood,max(grass,field.b));
      float vegetation=openLand*smoothstep(.14,.69,wildWeight);
      float loose=openLand*max(field.a,smoothstep(.035,.096,gsi.r-gsi.b)*gsi.a);
      float undergrowth=max(wood,field.b);
      vec2 blockUV=vec2(mix(step(.3,loose),step(.33,undergrowth),step(.25,vegetation)),1.-step(.25,vegetation));
      vec2 t=ground/5.52;
      vec3 worn=soilSample(soilColour,t,blockUV);
      vec3 bump=soilSample(soilNormal,t,blockUV);
      vec3 macro=soilSample(soilColour,t.yx*.25,blockUV);
      // Worn concrete has darker occluded areas than pale Okinawan
      // aggregate. Tint the wear, keeping the mix in linear colour space.
      vec3 paving=vec3(dot(worn,vec3(.29,.55,.16)))*vec3(1.63,1.64,1.66);
      vec3 grit=mix(paving,worn*vec3(.94,.97,1.04),loose);
      vec3 naturalBed=mix(grit,worn*vec3(.61,.87,.56),vegetation);
      float nearGround=1.-smoothstep(28.,147.,depth);
      float coverStrength=openLand*(.41+.39*nearGround);
      vec3 stain=naturalBed*(.71+min(macro.g*1.9,.48));
      colour=mix(colour,mix(colour*.59+.49*stain,stain,.63),coverStrength);
      // Ground projections must not transplant stale cars onto parking
      // stripes, or cover the canopy in a second layer of recorded leaves.
      colour*=1.-.13*wood;
      colour*=1.-wet*(.22+.13*openLand);
`;
export const soilNormals = `
      #include <normal_fragment_begin>
      vec2 facets=(bump.rg*2.-1.)*mix(.38,.74,vegetation);
      normal=normalize(normal+(viewMatrix[0].xyz*facets.x-viewMatrix[2].xyz*facets.y)*openLand*nearGround);
      roughnessFactor=mix(.85,clamp(bump.b,.58,1.),openLand);
      roughnessFactor=mix(roughnessFactor,.37,wet*(1.-.7*wildWeight));
      roughnessFactor=mix(roughnessFactor,.25,water);
`;
