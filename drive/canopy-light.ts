import type * as T from "three";

import { night } from "./day-cycle.ts";

// In low light the broad sky bounce dominates over the yellow underleaf.
// Preserve direct, local highlights from real scene lights. Apply in linear
// colour, before fog, output colour conversion or multisample coverage.
export function leafResponse(s: T.WebGLProgramParametersWithUniforms) {
  s.uniforms.leafNight = night;
  s.fragmentShader =
    "uniform float leafNight;\n" +
    s.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
  if (leafNight>.5) {
    float leafY=dot(outgoingLight,vec3(.2126,.7152,.0722));
    float dim=1.-smoothstep(.068,.28,leafY);
    vec3 skyLeaf=vec3(.61,.84,1.09)*leafY;
    outgoingLight=mix(outgoingLight,mix(outgoingLight,skyLeaf,.59)*.84,dim);
  }
  #include <opaque_fragment>`,
    );
}
