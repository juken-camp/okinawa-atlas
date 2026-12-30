// Only the seaward supports from shoreFill use the 0.8–0.9 UV band.
// Keep gently sloping banks on the normal XZ material. On a steep
// face, the same projection can stretch a 5 cm patch over 1.6 m.
export const shoreMask = `
       bool coastal=kerbUV.y>.78&&kerbUV.y<.93;
       float wall=0.;
       vec3 faceN=vec3(0.);
       if(coastal){
          faceN=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition)));
          wall=1.-smoothstep(.18,.42,abs(dot(faceN,viewMatrix[1].xyz)));
       }
`;

export const shoreGrain = `
      float saltNoise(vec2 p){
         vec2 a=floor(p),f=fract(p);
         f=f*f*(3.-2.*f);
         return mix(
           mix(granular(a),granular(a+vec2(1.,0.)),f.x),
           mix(granular(a+vec2(0.,1.)),granular(a+1.),f.x),f.y);
      }
`;

// Illustrative shuttering, not surveyed joint locations. Anchor the
// weathering to mean sea level, independent of the road's grade, the
// streamed batch origin or the camera. Units are scene metres.
export const shoreFinish = `
       if(wall>0.){
          vec3 up=viewMatrix[1].xyz;
          vec2 m=vec2(kerbUV.x,69.*(cameraPosition.y-dot(vViewPosition,up)));
          vec2 footprint=max(fwidth(m),vec2(.001));
          float scale=max(footprint.x,footprint.y);
          float patches=saltNoise(m*.71);
          float detail=(saltNoise(m*4.3)-.5)*(1.-smoothstep(.08,.23,scale));
          float grain=(granular(floor(m*53.))-.5)*(1.-smoothstep(.006,.019,scale));
          vec2 block=vec2(5.4,1.8);
          vec2 q=m+vec2(1.37,.18);
          vec2 seam=(fract(q/block+.5)-.5)*block;
          vec2 width=vec2(.024,.012);
          vec2 cut=min(vec2(1.),width/footprint)
             *clamp(.5+(.5*width-abs(seam))/footprint,0.,1.);
          float panel=granular(floor(q/block)+vec2(23.,9.))-.5;
          float water=m.y+.29*(patches-.5)+.14*detail;
          float damp=1.-smoothstep(.19,1.13,water);
          float algae=(1.-smoothstep(.12,.54,water))*(.55+.38*patches+.35*detail);
          float salt=smoothstep(.31,.58,water)*(1.-smoothstep(.56,1.,water));
          vec3 base=vec3(.315,.309,.283)*(.92+.15*patches+.17*detail+.23*grain+.083*panel);
          base=mix(base,vec3(.126,.134,.114),.82*damp);
          base=mix(base,vec3(.056,.083,.053),algae)+.042*salt;
          base*=1.-.49*cut.x-.24*cut.y;
          diffuseColor.rgb=mix(diffuseColor.rgb,base,wall);
          roughnessFactor=mix(roughnessFactor,.87-.31*damp+.09*detail+.06*grain,wall);
          vec3 tangent=cross(up,faceN);
          pathBump+=wall*(up*(.06*grain+.045*detail+.10*cut.y*sign(seam.y))
             +tangent*(.075*detail+.12*cut.x*sign(seam.x)));
          facets*=1.-wall;
       }
`;
