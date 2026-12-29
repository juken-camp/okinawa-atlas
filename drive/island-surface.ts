// Shared by every ordinary street district. No camera-relative noise and no
// displacement of coastlines, right-of-way surfaces or measured elevations.
// The 128 x 69 m district sides contain whole periods of every UV transform.
export const patchSamples = `
      vec2 zone=ground/69.;
      float fieldNoise=texture2D(islandField,zone*.25).b-.5;
      float fineNoise=texture2D(islandField,mat2(2.,3.,-3.,2.)*zone).b-.5;
      float variation=clamp(.98+.48*fieldNoise+.32*fineNoise,.69,1.25);
      float soilPatch=clamp(.95+.72*fieldNoise+.47*fineNoise,.54,1.33);
`;

export const cropColour = `
      // Fine furrows and broad patches of drying / young crops. This is an
      // illustration of mapped cropland, never an inventory of planted rows.
      vec2 rowAxis=vec2(48.,36.);
      float row=dot(zone,rowAxis)+fieldNoise*2.1+.22*fineNoise;
      float rowDetail=1.-smoothstep(.16,.48,fwidth(row));
      float till=sin(row*6.283185)*rowDetail;
      float cropCover=clamp(.61+.42*plants+.59*fieldNoise+.44*fineNoise+.1*till,.15,1.);
      vec3 fieldColour=mix(earth*vec3(.63,.5,.38),turf*vec3(.87,.99,.72),cropCover);
      groundColor=mix(groundColor,fieldColour*soilPatch,field.b*activity);
`;

// Always decode before the wider blur. An average of opaque tags
// would invent a rocky beach at the transition from sand to a quay.
export const shoreWeights = `
vec3 beachTypes(vec4 f){
  float rocks=max(f.a+f.b-1.,0.);
  return vec3(rocks,f.a-rocks,f.b-rocks);
}
`;

// Resolve the two continuous material channels before applying noise.
// The width of the transition and the tideline are visual estimates.
// Preserve painted lots, rights of way, active paths, and park surfaces.
export const littoral = `
      vec3 kinds=beachTypes(coast);
      if(tideCoverage>.001) {
        // Only blend finishes, never the signed water boundary. At this
        // resolution the extra taps are two metres away in world space.
        vec2 stepUV=2./vec2(textureSize(shore,0));
        vec2 ex=vec2(stepUV.x,0.), ey=vec2(0.,stepUV.y);
        kinds=.36*kinds+.16*(
            beachTypes(textureLod(shore,parcelUV+ex,0.))+
            beachTypes(textureLod(shore,parcelUV-ex,0.))+
            beachTypes(textureLod(shore,parcelUV+ey,0.))+
            beachTypes(textureLod(shore,parcelUV-ey,0.)));
      }
      float shoreRock=kinds.x;
      float shoreBank=kinds.y;
      float shoreSand=kinds.z;
      float dryMetres=max(-shoreM,0.);
      float bankMask=shoreBank*(1.-smoothstep(9.5,15.,dryMetres));
      float beachMask=shoreSand*(1.-smoothstep(5.,13.,dryMetres-5.*fineNoise-8.*fieldNoise));
      float stoneMask=shoreRock*(1.-smoothstep(2.7,8.4,dryMetres-5.*fineNoise));
      float unbuilt=1.-clamp(max(max(asphalt,boundary),max(stripe,max(garden,sealed)*within)),0.,1.);
      float fringe=tideCoverage*unbuilt;
      float drift=clamp(bankMask+beachMask+stoneMask,0.,1.);
      float strand=fringe*drift;
      float aggregate=clamp((beachMask+stoneMask)/max(drift,.001),0.,1.);
      float damp=(1.-smoothstep(.3,2.95,dryMetres+.84*fineNoise+.63*fieldNoise))*aggregate;
`;

export const shoreFinish = `
      // The same scanned concrete and pale aggregate used inland. No
      // repeated white coastal line, no new sampler, no projection onto
      // raised road slabs or walls. Values are linear reflectance.
      if(strand>.001) {
        vec3 lum=vec3(.29,.56,.15);
        float grain=clamp(dot(worn,lum)*1.54+dot(macro,lum)*.51,.09,.91);
        float variance=1.+fieldNoise*.37+fineNoise*.26;
        float salt=(1.-smoothstep(.2,1.7,dryMetres+fineNoise));
        vec3 embankment=vec3(.95,.922,.858)*(.114+grain*.68)*variance;
        embankment*=1.-.34*salt;
        vec3 coral=vec3(.985,.884,.702)*(.31+grain*.62)*variance;
        vec3 rock=vec3(.97,.953,.872)*(.038+grain*grain*.42)*variance;
        vec3 finish=(bankMask*embankment+beachMask*coral+stoneMask*rock)/max(.001,drift);
        finish*=1.-.39*damp-.22*wet;
        colour=mix(colour,finish,strand*(.94-.26*coverage));
      }
`;

// Wind-driven slope and micro-normal for the same water mask used by the
// ground. Offscreen ripples converge to the undisturbed normal via mipmaps.
// In particular, never drive colour or specularity with a sand tile: even
// an isolated dark grain repeats at a constant interval in the aerial view.
export const lagoonResponse = `
      vec2 seaSlope=vec2(0.);
      float edgePixel=min(fwidth(shoreM),.64);
      vec2 dx=dFdx(zone),dy=dFdy(zone);
      vec3 waterColour=vec3(.03,.19,.27);
      if(water>.001){
        vec2 wind=vec2(.8,.6)*windTime;
        // Two differently directed wave trains. Derivatives of height have
        // to be rotated back to the same world frame before being combined.
        mat2 chopAxis=mat2(5.,4.,-4.,5.);
        vec3 swell=textureGrad(islandField,zone*2.-wind*.036,dx*2.,dy*2.).rgb-.5;
        vec3 chop=textureGrad(islandField,chopAxis*zone-wind*.084,chopAxis*dx,chopAxis*dy).rgb-.5;
        seaSlope=(swell.xy*.31+(chop.xy*chopAxis)*.033)*(.84+.66*wet);
        float ebb=sin(windTime*1.47+fieldNoise*6.+swell.b*2.);
        float shelf=tideCoverage*(1.-smoothstep(0.,20.,shoreM));
        float blue=smoothstep(.012,.09,gsi.b-gsi.r)*gsi.a;
        // Sample local aerial colour only when it is compatible with water.
        // Ignore building/boat pixels, and never infer bathymetry.
        float shoal=clamp(.21+fieldNoise*.45+blue*(.48*gsi.g+.51)+.42*shelf,0.,1.);
        vec3 lagoon=mix(vec3(.019,.095,.15),vec3(.018,.293,.325),shoal);
        vec3 bottomColour=clamp(gsi.rgb,vec3(.009,.052,.104),vec3(.11,.36,.39));
        waterColour=mix(lagoon,bottomColour,blue*.45);
        float glint=clamp(swell.b*.085+chop.b*.041,-.034,.058);
        waterColour*=1.+fieldNoise*.19+fineNoise*.064;
        waterColour+=vec3(.49,.85,.89)*glint;
        float runUp=abs(shoreM-.88-.31*ebb-.89*swell.b-.36*chop.b);
        float spray=1.-smoothstep(.028,.36+edgePixel,runUp);
        // Break the line against mapped sand. Suppress foam on quays.
        waterColour*=1.-.34*shoreBank*shelf*(1.-smoothstep(0.,3.6,shoreM));
        float breaker=mix(.027,.38,max(mappedSand,shoreSand))+.21*shoreRock;
        waterColour+=spray*shelf*breaker*(1.-shoreBank)*
                    smoothstep(-.36,.3,.09+fineNoise+chop.b);
      }
      diffuseColor.rgb=mix(colour,waterColour,water);
`;

// Three's environment map supplies the rough reflection lobe, including
// the selected lighting condition and solar orientation. Do not emit light
// or paint a daylight highlight in a night/rain scene.
export const lagoonNormals = `
      vec3 seaNormal=normalize(viewMatrix[1].xyz-viewMatrix[0].xyz*seaSlope.x
                                   -viewMatrix[2].xyz*seaSlope.y);
      normal=normalize(mix(normal,seaNormal,water));
      float seaFilter=smoothstep(.025,.22,length(dx)+length(dy));
      roughnessFactor=mix(roughnessFactor,.19+.09*wet+.1*seaFilter,water);
`;
