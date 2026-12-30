import {
  ShaderChunk,
  Vector2,
  Vector3,
  type MeshStandardMaterial,
  type WebGLProgramParametersWithUniforms,
} from "three";

// Poly Haven asphalt_02 is 3 m square. Keep both streets in one local
// frame without losing grain to Float32 on the western islands. The
// frame is fixed for the whole route, including seeks and side streets.
// A 5-unit translation shifts each axis by exactly 115 repeats. All
// rotations and frequencies below preserve an integral translation.
export function asphaltFrame(
  m: MeshStandardMaterial,
  scale?: { value: number },
) {
  const value = new Vector2();
  const eye = new Vector3();
  m.onBeforeRender = (_r, _s, _c, g, mesh) => {
    if (scale) scale.value = g.userData.paintScale ?? 1;
    const o = g.userData.asphaltOrigin;
    if (o) value.copy(o);
    else value.set(0, 0);
    // Three has already set modelViewMatrix. Transform the shared
    // anchor in double precision before the uniforms become floats.
    eye.set(value.x, 0, value.y).applyMatrix4(mesh.modelViewMatrix);
  };
  return (s: WebGLProgramParametersWithUniforms) => {
    s.uniforms.blockOrigin = { value };
    s.uniforms.blockEye = { value: eye };
    // These road sheets are ordinary meshes. Project offsets from the
    // anchor to avoid subtracting island-scale positions in view space.
    // Leave world position and shadow coordinates unchanged.
    s.vertexShader =
      "uniform vec2 blockOrigin;uniform vec3 blockEye;\n" +
      s.vertexShader.replace(
        "#include <project_vertex>",
        `vec3 eyeOffset=mat3(modelViewMatrix)*(transformed-vec3(blockOrigin.x,0.,blockOrigin.y));
        vec4 mvPosition=vec4(eyeOffset+blockEye,1.);
        gl_Position=projectionMatrix*mvPosition;`,
      );
  };
}
export const asphaltVertex = `
 vNormalMapUv=(position.xz-blockOrigin)*23.;
`;

// Shared by a ribbon and the surrounding street triangles. Rotate two
// samples of the same scan, including its roughness and pores. A slower
// variation prevents the long crack from repeating across a junction.
// Return the normals to the original XZ basis before mixing them.
export const asphalt = `
 vec2 asphaltUV=vNormalMapUv;
 mat2 grainA=mat2(.8,.6,-.6,.8), grainB=grainA;
 // Warp wavelengths are integral divisors of the 345 m origin grid.
 // The maximum local change in scale is approximately 12 percent.
 vec4 wave=sin(vec4(dot(asphaltUV,vec2(13.,11.)),dot(asphaltUV,vec2(4.,-9.)),dot(asphaltUV,vec2(-14.,-11.)),dot(asphaltUV,vec2(-9.,5.)))*.05463639398);
 vec2 poreA=grainA*asphaltUV+wave.xy*vec2(.111,.189);
 vec2 poreB=grainB*asphaltUV+wave.zw*vec2(.098,.191)+vec2(.385,.623);

 // The broad mask is for changes in the mix, not another high
 // frequency layer of stones. At least 7 cm of footprint even up close.
 vec2 gx=dFdx(asphaltUV), gy=dFdy(asphaltUV);
 // Squared texels per pixel, 768 x 768. The longest screen axis
 // alone smears across the road at grazing angles. Use the projected
 // area for colour, bounded to 1.58 mip levels below the long axis,
 // and filter the roughness and normals more conservatively.
 float major=max(dot(gx,gx),dot(gy,gy));
 float area=abs(gx.x*gy.y-gx.y*gy.x);
 float scanLOD=0.5*log2(max(1.,major*589824.));
 float chipsLOD=0.5*log2(max(1.,max(.112*major,.784*area)*589824.));
 float poresLOD=0.5*log2(max(1.,max(.432*major,.893*area)*589824.));
 vec3 patches=textureLod(map,asphaltUV*(14./115.)+vec2(.4,.7),max(1.1,scanLOD-3.04)).rgb;
 float tone=clamp(.97+.94*(patches.g-.11),.81,1.11);
 float repairs=smoothstep(.055,.167,patches.g);
 float blend=.025+.95*smoothstep(.29,.79,repairs);
 // Keep the 3 m scan at its nominal scale. Its one deep seam at
 // u=.12 would form a visible lattice. Use an intact part of the same
 // sample as a donor, including its pores and roughness.
 vec2 d=abs(fract(vec2(poreA.x,poreB.x)+.38)-.5);
 vec2 scar=vec2(1.)-smoothstep(vec2(.028),vec2(.078),d);
 vec2 worn=scar*vec2(1.,.985);
 blend=mix(mix(blend,1.,worn.x),0.,worn.y);
 vec3 chips=textureLod(map,poreA,chipsLOD).rgb;
 vec3 patina=textureLod(map,poreB,chipsLOD).rgb;
 // Preserve the detail contrast where scans mix.
 vec3 grainColour=mix(chips,patina,blend);
 float detail=1.+1.2*blend*(1.-blend);
 grainColour=max(vec3(.009),vec3(.111)+(grainColour-vec3(.111))*detail);
 vec3 road=grainColour*vec3(.914,.988,1.069)*tone;
 float scuff=clamp(.65+grainColour.r*1.88+.17*(tone-.9),.57,1.);
 vec2 asphaltARM=mix(textureLod(roughnessMap,poreA,poresLOD).rg,textureLod(roughnessMap,poreB,poresLOD).rg,blend);
 vec3 smallA=textureLod(normalMap,poreA,poresLOD).xyz*2.-1.;
 vec3 smallB=textureLod(normalMap,poreB,poresLOD).xyz*2.-1.;
 vec3 grain=mix(vec3(smallA.xy*grainA,smallA.z),vec3(smallB.xy*grainB,smallB.z),blend);
 float coverAO=asphaltARM.r;
`;

// The two channels are packed in one local image. Avoid a second read
// at the old UV, including in the indirect specular occlusion term.
export const occlusion = ShaderChunk.aomap_fragment.replace(
  "texture2D( aoMap, vAoMapUv ).r",
  "coverAO",
);

export const wheelWear = `
 float laneSpace=2.*edge/n;
 float fromLaneCentre=abs(mod(lateral+edge,laneSpace)-laneSpace*.5);
 float wheelPath=abs(fromLaneCentre-.72);
 float polish=1.-smoothstep(.04,.48,wheelPath);
 road*=1.-.146*polish;
`;

export const asphaltResponse = `
 float shoulderDamp=smoothstep(.81,1.,edgeFraction);
 float wetness=clamp(roadWet*(.82+.12*repairs+.1*shoulderDamp+.095*polish),0.,1.);
 float dry=clamp(asphaltARM.g-.054*polish,.54,.95);
 float roughnessFactor=mix(dry,.327+.12*repairs-.04*polish,wetness);
 diffuseColor.rgb*=1.-.342*wetness;
`;

// Leave the HDR environment in charge outside the reflected wall field.
// No hard ring at the old 65 m cutoff or across branch seams.
export const asphaltReflection = `
 if(roadWet>.01&&!paving&&length(vViewPosition)<.94){
    float fade=1.-smoothstep(.53,.94,length(vViewPosition));
    vec3 eye=normalize(vViewPosition);
    vec3 ray=inverseTransformDirection(reflect(-eye,normal),viewMatrix);
    vec3 mirror=cityReflection(vViewPosition,ray,vec3(.217,.289,.347));
    float incidence=1.-max(dot(eye,normal),0.);
    outgoingLight=mix(outgoingLight,mirror,fade*.30*wetness*incidence*incidence*(.3+.7*repairs));
 }
`;
