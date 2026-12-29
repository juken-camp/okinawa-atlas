import { ShaderChunk } from "three";

// The perspective shadow grid is coarser in the distance. A single depth
// reference for all 16 soft taps paints false bands on broad sunlit walls.
// Project the receiver plane to each tap instead. Keep the existing contact
// bias, kernel, and the spot/point paths. No new samples or shadow render.
const start = "#elif defined( SHADOWMAP_TYPE_PCF_SOFT )";
const end = "#elif defined( SHADOWMAP_TYPE_VSM )";
const shadow = ShaderChunk.shadowmap_pars_fragment;
const begin = shadow.indexOf(start),
  finish = shadow.indexOf(end, begin);
const taps = shadow
  .slice(begin, finish)
  .replace(
    /texture2DCompare\( shadowMap, (uv[^;\n]*?), shadowCoord\.z \)/g,
    "texture2DCompare( shadowMap, $1, shadowCoord.z + dot(wallReceiverSlope, ($1)-shadowCoord.xy) )",
  );
// In this scene there is one shadow-casting light, the sun. If a material
// acquires other shadow casters, use standard Three filtering for all lights.
const condition =
  "defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF_SOFT ) && NUM_DIR_LIGHT_SHADOWS == 1 && NUM_SPOT_LIGHT_SHADOWS == 0";
const patched = `vec2 wallReceiverSlope = vec2(0.);
${shadow.slice(0, begin)}${taps}${shadow.slice(finish)}`;

export function receiveFacadeSun(fragment: string) {
  // Compute before Three's directLight.visible divergence. Dividing by w
  // before the derivatives is important: this map is deliberately non-affine.
  return fragment
    .replace("#include <shadowmap_pars_fragment>", patched)
    .replace(
      "#include <lights_fragment_begin>",
      `
#if ${condition}
    vec4 wallClip = vDirectionalShadowCoord[0];
    vec3 wallMap = wallClip.xyz / max(.001,wallClip.w);
    vec3 wallPlane = cross(dFdx(wallMap),dFdy(wallMap));
    if(abs(wallPlane.z)>1.e-15 && wallClip.w>.001)
      wallReceiverSlope = clamp(-wallPlane.xy/wallPlane.z,vec2(-6.),vec2(6.));
#endif
#include <lights_fragment_begin>`,
    );
}
