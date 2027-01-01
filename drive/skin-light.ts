// Normalized diffuse response for the existing directional lights. The
// (1+w)^2 denominator preserves the hemispherical energy of Lambert.
// Different penetration lengths approximate the warm edge of shaded skin.
// directLight already includes distance, projector and shadow attenuation.
export const actorDaylight = `
#include <lights_physical_pars_fragment>
void actorKey(const in IncidentLight directLight, const in vec3 position,
 const in vec3 n, const in vec3 v, const in vec3 clearcoat,
 const in PhysicalMaterial m, inout ReflectedLight result){
 RE_Direct_Physical(directLight,position,n,v,clearcoat,m,result);
 if(cut.w<.5){
   float mu=dot(n,directLight.direction);
   const vec3 w=vec3(.31,.20,.138);
   vec3 flux=max(vec3(0.),mu+w)/((1.+w)*(1.+w));
   result.directDiffuse+=.83*(flux-max(mu,0.))*directLight.color*BRDF_Lambert(m.diffuseColor);
 }
}
#undef RE_Direct
#define RE_Direct actorKey
`;

export const actorSheen = `
#include <roughnessmap_fragment>
roughnessFactor*=surface.z;
if(cut.w<.5){
  // The four clothed models share two source materials. Keep the tint
  // stable across culling, mirrored views, light changes and arm motion.
  #ifdef USE_COLOR
    float swatch=fract(dot(vColor.rgb,vec3(41.73,13.98,26.65)));
    diffuseColor.rgb*=mix(vec3(.74,.645,.605),vec3(.965,.891,.853),swatch);
  #endif
  roughnessFactor=.535+.125*surface.y;
}else if(abs(cut.w-4.)<.5){
  // A smooth cornea above the existing brown iris texture.
  diffuseColor.rgb*=vec3(.98,1.025,1.035);
  roughnessFactor=.31;
}else if(abs(cut.w-2.)<.5){
  roughnessFactor=.625;
}else if(cut.w>4.5){
  // Preserve the translucent tips of brows and lashes in an opaque pass.
  // They sit directly against the face, unlike the silhouette of the hair.
  float tip=1.-smoothstep(.34,.9,diffuseColor.a);
  diffuseColor.rgb+=vec3(.21,.124,.077)*tip+vec3(.014,.009,.006);
}
`;

// A broad, filtered skylight reflection on the cornea. The lighting
// already includes the local sky and the scene's day/night transition.
export const eyeReflection = `
  #if defined(RE_IndirectDiffuse)
  if(abs(cut.w-4.)<.5){
    vec2 d=normal.xy-vec2(-.19,0.)-.21*viewMatrix[1].xy;
    float footprint=.006+.17*dot(fwidth(d),fwidth(d));
    float spot=exp2(-dot(d,d)/footprint)*(.006/footprint);
    vec3 bounce=irradiance;
    #if defined(RE_IndirectSpecular)
      bounce+=iblIrradiance*.48;
    #endif
    reflectedLight.indirectSpecular+=bounce*(.34*spot+.008)*(.99-.49*surface.y);
  }
  #endif
`;
