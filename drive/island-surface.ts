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
        waterColour+=spray*shelf*mix(.027,.38,mappedSand)*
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
