// Metre UVs on each roof plane and on the narrow concrete cap. Frequency
// fade avoids flicker in motion. Reuse the district's mineral/PBR samplers.
export const roofFinishShader = /*glsl*/ `
  vec2 ridgeSlope=vec2(0.);
  float roofGloss=0.;
  if(facade.z< -44.5) {
    // RC fascia. Recess at the lower drip edge, fine efflorescence under
    // the flashing, rain streaks descending in the gravity direction.
    vec2 uv=facade.xy;
    float face=clamp(uv.y,0.,1.);
    float fade=1.-smoothstep(.15,.58,fwidth(face));
    float stain=texture2D(concrete,uv*vec2(.23,.022)).r;
    float leak=texture2D(concrete,uv*vec2(1.6,.085)).r;
    float tracks=(1.-smoothstep(.068,.19,leak*.62+stain*.38))*(.24+.76*face);
    float drip=1.-smoothstep(.025,.12,abs(face-.16));
    float seal=smoothstep(.83,.92,face);
    diffuseColor.rgb*=mix(vec3(.93),vec3(.37,.34,.27),tracks*.91);
    diffuseColor.rgb*=clamp(.74+aging.r+.35*(stain-.17),.54,1.1)*(.86+fade*(.25*seal-.41*drip));
  }else if(facade.z< -41.5){
    bool ceramic=facade.z> -42.5;
    bool metal=!ceramic&&facade.z> -43.5;
    vec2 course=facade.xy*(ceramic?vec2(4.65,3.55):vec2(2.35,1.0));
    vec2 wave=fract(course);
    vec2 fade=1.-smoothstep(vec2(.14),vec2(.74),fwidth(course));
    float cap=1.-smoothstep(.065,.183,abs(wave.x-.5));
    float ledge=(1.-smoothstep(.007,.081,wave.y))*fade.y;
    float lime=1.-smoothstep(.014,.059,abs(abs(wave.x-.5)-.137));
    vec2 grain=texture2D(concrete,facade.xy*vec2(.34,.092)).rg;
    vec2 q=floor(course);
    float lot=fract(.73*fract(q.y*.771)+fract(q.x*.39)+q.y*.211)-.5;
    if(ceramic){
      // Lime seams on oxidised tiles, with weather-dependent roughness.
      vec3 mortar=vec3(.60,.535,.42);
      diffuseColor.rgb=mix(diffuseColor.rgb,mortar,.56*lime*fade.x);
      diffuseColor.rgb*=(1.+.13*cap*fade.x-.36*ledge+.17*lot*fade.x*fade.y);
      ridgeSlope=vec2(sin(6.28318*wave.x)*.31*fade.x,-.19*ledge);
      roofGloss=.19;
    } else {
      float seam=1.-smoothstep(.012,.08,abs(wave.x-.5));
      diffuseColor.rgb*=1.-.32*seam*fade.x;
      ridgeSlope.x=sin(6.28318*wave.x)*fade.x*(metal?.22:.09);
      roofGloss=metal?.44:.1;
    }
    diffuseColor.rgb*=clamp(.57+aging.r+.93*grain.x,.58,1.12)*(1.-.27*rainGloss);
  }else if(facade.z>=0. && facade.y < 0.){
    // The wall extends below its original datum to close the cut in the
    // terrain. Never wrap a shop window, sill, or apartment into the plinth.
    // A separate rough concrete base meets the ground across sloped sites.
    vec2 p=vec2(facade.x*8.,-facade.y*6.5);
    float depth=p.y;
    vec2 batten=p*vec2(.55,1.16);
    vec2 fw=max(fwidth(batten),vec2(.0001));
    vec2 edge=abs(fract(batten+.5)-.5);
    vec2 seam=(1.-smoothstep(vec2(.002),vec2(.006)+fw*.63,edge))*
              (1.-smoothstep(vec2(.03),vec2(.15),fw));
    float tracks=texture2D(concrete,p*vec2(.86,.079)+.31).r;
    float bleed=clamp((tracks-.065)*2.7,0.,1.);
    float dark=clamp(.59+aging.r+.75*tracks,.55,1.16);
    float top=1.-smoothstep(0.,.21,depth);
    float algae=smoothstep(.14,.84,depth)*bleed;
    vec3 base=mix(vec3(.41,.386,.345),vec3(.204,.218,.172),algae);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.),.62)*base*dark*
      (1.-.27*max(seam.x,seam.y)-.29*top)*(.85+.15*minerals.r);
    diffuseColor.rgb*=1.-.26*rainGloss;
  }else `;
