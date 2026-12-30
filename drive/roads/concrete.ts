// Shared scene versions expose four independent slices. Use the concrete
// slice directly in that case. Reading a legacy uniform's .value on those
// versions would allocate a second 2x2 texture and its whole mip chain.
export function concreteSamplers(uniforms: Record<string, { value: unknown }>) {
  const layered = (name: string) =>
    (uniforms[name]?.value as { isDataArrayTexture?: boolean } | undefined)
      ?.isDataArrayTexture === true;
  if (layered("soilColourLayers") && layered("soilNormalLayers"))
    return `
 uniform highp sampler2DArray soilColourLayers,soilNormalLayers;
 #define roadDye(p,l) textureLod(soilColourLayers, vec3((p)*2.-vec2(0.,1.),2.), l)
 #define roadGrain(p,l) textureLod(soilNormalLayers, vec3((p)*2.-vec2(0.,1.),2.), l)
`;
  return `
 uniform sampler2D soilColour,soilNormal;
 #define roadDye(p,l) textureLod(soilColour, p, l)
 #define roadGrain(p,l) textureLod(soilNormal, p, l)
`;
}

// The concrete quadrant of the existing ground atlas. The source
// scan is 5 m square, so one 345 m change of origin is 69 tiles here.
// Avoid the other three ground finishes in the atlas' coarser mips.
// At distance, converge to the mean of the swatch in linear colour.
// Only lanes with a mapped run receive illustrative transverse joints.
export const concrete = `
 if(castRoad){
    vec2 u=fract(asphaltUV*.6+wave.xy*vec2(.075,.111));
    vec2 v=fract(vec2(-asphaltUV.y,asphaltUV.x)*.6+wave.wz*vec2(.124,.079)+vec2(.18,.71));
    vec2 edgeU=min(u,1.-u), edgeV=min(v,1.-v);
    float mixA=smoothstep(0.,.027,min(edgeU.x,edgeU.y));
    float mixB=smoothstep(0.,.027,min(edgeV.x,edgeV.y));
    vec2 first=vec2(.004,.504)+.492*u;
    vec2 second=vec2(.004,.504)+.492*v;
    float split=(1.-mixA*(1.-blend))*mixB;
    float cementLOD=max(0.,chipsLOD-1.76);
    float detailWeight=(1.-smoothstep(1.55,4.1,cementLOD))*max(mixA,mixB);
    vec3 concreteBase=mix(roadDye(first,min(cementLOD,2.)).rgb,
                          roadDye(second,min(cementLOD,2.)).rgb,split);
    float stain=mix(.059,dot(concreteBase,vec3(.29,.55,.16)),detailWeight);
    float bumpLOD=clamp(poresLOD-1.76,0.,2.);
    vec3 ab=roadGrain(first,bumpLOD).rgb;
    vec3 cd=roadGrain(second,bumpLOD).rgb;
    vec3 aggregate=mix(ab,vec3(cd.g,1.-cd.r,cd.b),split);
    vec2 flecks=(aggregate.rg*2.-1.)*detailWeight;
    grain=vec3(flecks+.26*grain.xy,1.);
    asphaltARM.g=mix(.893,aggregate.b,detailWeight*.72);
    coverAO=mix(coverAO,.96,.68);
    float slab=clamp(.211+1.36*(stain-.059)+.62*(grainColour.g-.111),.068,.41);
    road=vec3(1.03,1.,.967)*slab*tone;
    if(lanes>=2.){
      float join=bars(stripeM,8.,.009,pixel.y);
      float centre=band(lateral,.007,pixel.x);
      road*=1.-.59*max(join,centre);
      coverAO*=1.-.24*max(join,centre);
    }
 }
`;
