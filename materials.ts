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
