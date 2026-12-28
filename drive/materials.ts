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
 return texture(terrainDetail,vec3(p,quadrant.x+2.*quadrant.y)).rgb;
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
    soilColour: { value: soilSwatches(redraw) },
    soilNormal: {
      value: terrainSwatches("street/soil-normal.webp", 0x8080d2, redraw),
    },
  };
}

export const soilSamples = `
uniform highp sampler2DArray soilColour,soilNormal;
uniform sampler2D islandField;
uniform float windTime;
uniform float wet;
vec3 soilSample(highp sampler2DArray atlas,vec2 coords,vec2 tile){
  return texture(atlas,vec3(coords,tile.x+2.*tile.y)).rgb;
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
      // Break up the soil swatch without shifting parcel boundaries.
      // Both frequencies are continuous at x/z district boundaries.
      vec2 t=ground/5.52+vec2(.52,-.29)*fieldNoise;
      vec3 worn=soilSample(soilColour,t,blockUV);
      vec3 bump=soilSample(soilNormal,t,blockUV);
      vec3 macro=soilSample(soilColour,t.yx*.25,blockUV);
      // Worn concrete has darker occluded areas than pale Okinawan
      // aggregate. Tint the wear, keeping the mix in linear colour space.
      vec3 paving=vec3(dot(worn,vec3(.29,.55,.16)))*vec3(1.63,1.64,1.66);
      vec3 grit=mix(paving,worn*vec3(.94,.97,1.04),loose);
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
      // Measured neutral XY of each downloaded normal tile. In particular
      // the loose gravel JPEG was encoded around 184, not 128. An uncorrected
      // sample would lean the whole surface towards one corner.
      vec2 neutral=mix(vec2(.499),vec2(.522),blockUV.x);
      neutral=mix(neutral,mix(vec2(.5),vec2(.721,.719),blockUV.x),blockUV.y);
      vec2 facets=(bump.rg-neutral)*mix(.85,1.37,vegetation);
      normal=normalize(normal+(viewMatrix[0].xyz*facets.x-viewMatrix[2].xyz*facets.y)*openLand*nearGround);
      roughnessFactor=mix(.85,clamp(bump.b,.58,1.),openLand);
      roughnessFactor=mix(roughnessFactor,.37,wet*(1.-.7*wildWeight));
      ${lagoonNormals}
`;
