// The web is sheltered under the cantilever. Approximate the loss
// of sky light near its top without casting the foundation into the
// shadow map. Use the flat face normal to leave the soffit alone.
// All variation is in metres along the bridge and down from the lip.
export const girderFinish = `
        if(kerbUV.y<0. && kerbUV.y>-.5){
           float slope=abs(dot(normal,viewMatrix[1].xyz));
           if(slope<.73){
              vec2 m=vec2(kerbUV.x,-16.*kerbUV.y-1.);
              float web=1.-smoothstep(.39,.73,slope);
              float scale=max(px.x,16.*px.y);
              float d=max(0.,m.y);
              float openSky=d*inversesqrt(d*d+.24);
              vec3 shade=mix(vec3(.35,.39,.46),vec3(1.),openSky);
              float wash=(saltNoise(m*1.18)-.5)*(1.-smoothstep(.18,.52,scale));
              float streak=(saltNoise(m*vec2(5.7,.48))-.5)*(1.-smoothstep(.04,.16,px.x));
              float fleck=(granular(floor(m*76.))-.5)*(1.-smoothstep(.006,.022,scale));
              float grain=(.19*wash+.22*streak+.24*fleck)*smoothstep(.0002,.002,px.x);
              diffuseColor.rgb*=mix(vec3(1.),shade*(1.+grain),web);
              roughnessFactor+=.24*grain*web;
           }
        }
`;
