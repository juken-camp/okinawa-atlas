import type { WebGLProgramParametersWithUniforms } from "three";
import { reflections } from "./skyline";
import { glassTrees } from "./window-grove";
import { movingGlass } from "./window-motion";
import { reflectedSky, skyOffset, solarRay, lowSun } from "./sun";

// A single view of the opposite block for elevated and shop windows. No
// extra renderer, environment probe or independent moving-actor timeline.
export function shareGlazing(shader: WebGLProgramParametersWithUniforms) {
  reflections(shader, () => {});
  glassTrees(shader);
  movingGlass(shader);
  shader.uniforms.glazing = reflectedSky;
  shader.uniforms.skyOffset = skyOffset;
  shader.uniforms.solarRay = solarRay;
  shader.uniforms.lowSun = lowSun;
}

// Inputs: eyePos, ray and reflection in the same units as streets(). The
// caller applies the glass Fresnel term to the resulting outdoor radiance.
export const reflectedStreet = /* glsl */ `
  vec3 street=mix(vec3(.091,.103,.105),vec3(.235,.248,.23),smoothstep(-.35,-.03,ray.y));
  vec3 outdoor=mix(street,reflection,smoothstep(-.037,.106,ray.y));
  float range=length(eyePos);
  if(range<1.12){
    float stopAt;
    vec3 skylineImage=traceBuildings(-eyePos,ray,outdoor,stopAt);
    if(range<.5 && motionCount>0)
      skylineImage=crossingImage(eyePos,ray,stopAt,skylineImage);
    if(range<.78 && treeCount>0.){
      vec3 trees=reflectedPlants(eyePos,ray,stopAt,skylineImage);
      skylineImage=mix(trees,skylineImage,smoothstep(.54,.78,range));
    }
    outdoor=mix(outdoor,skylineImage,1.-smoothstep(.77,1.12,range));
  }
`;
