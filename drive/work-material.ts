// Geometry coordinates are local metres, except u across a film roof
// or loading bay (one repeat per bay). PBR uses the existing sun, sky,
// indirect light, concrete and surface normals. No alpha sorting pass.
export const workMaterial = /*glsl*/ `
 if (facade.z < -60.5) {
   float part=-facade.z;
   vec2 p=facade.xy;
   vec2 fw=max(fwidth(p),vec2(.0001));
   float salt=texture2D(concrete,p*vec2(.27,.045)).r;
   float worn=texture2D(concrete,p*vec2(.89,.148)+vec2(.74,.19)).r;
   float damp=smoothstep(.27,.72,.70*minerals.r+salt*.55);
   float foot=smoothstep(.0,.92,p.y);
   vec3 source=diffuseColor.rgb;
   if (part<63.5) {
     bool canopy=part<61.5;
     bool end=part>62.5;
     vec2 grid=canopy?vec2(6.,1.32):end?vec2(6.,1.19):vec2(1.32,1.19);
     vec2 uv=p*grid;
     vec2 f=abs(fract(uv+.5)-.5);
     vec2 grad=fw*grid;
     // A 25 mm hoop cannot become a solid pixel at 35 m. Integrate
     // subpixel coverage and let the less frequent purlins recede.
     vec2 screen=1.-smoothstep(vec2(.004),vec2(.023)+grad*.56,f);
     screen*=min(vec2(1.),vec2(.046,.033)/max(vec2(.001),grad));
     screen*=1.-smoothstep(vec2(.14),vec2(.54),grad);
     float strap=max(screen.x*.84,screen.y*.27);
     float joint=(1.-smoothstep(.0,.008+fw.x,abs(fract(p.x+.5)-.5)))*(1.-smoothstep(.04,.42,fw.x));
     float grain=sin(6.28318*p.x*43.)*sin(6.28318*p.y*19.);
     float weave=grain*(1.-smoothstep(.002,.024,max(fw.x,fw.y)));
     float stain=smoothstep(.145,.37,.57*salt+.68*aging.r);
     float bridge=clamp(.77+.94*salt+.52*aging.r,.70,1.17);
     vec3 film=mix(source,vec3(.69,.754,.71),canopy?.21:.10);
     vec3 surface=normalize(cross(dFdx(eyePos),dFdy(eyePos)));
     float rim=1.-clamp(abs(dot(normalize(eyePos),surface)),.0,1.);
     vec3 ray=inverseTransformDirection(reflect(normalize(eyePos),surface),viewMatrix);
     vec3 sky=textureLod(glazing,domeUV(ray),3.).rgb;
     if(canopy) {
       // Tension folds between hoops, edge flashing and accumulated dust.
       float gutter=1.-smoothstep(.008,.088+fw.x,abs(fract(p.x+.5)-.5));
       float buckle=sin(uv.y*6.28318)*(1.-smoothstep(.09,.58,grad.y));
       film*=bridge*(.94+.048*buckle+.04*weave)*(1.-.225*gutter-.31*joint);
       film=mix(film,vec3(.56,.61,.58),.29*strap);
       ridgeSlope=vec2(.047*(1.-2.*fract(p.x)),buckle*.043);
       roofGloss=.42;
     } else {
       // Faded mesh, blue-green roll-up sides, opaque seal at soil level.
       float skirt=1.-smoothstep(.16,.35,p.y+.115*salt);
       float strip=(1.-smoothstep(.013,.058+.51*fw.y,abs(p.y-.46)))*min(1.,.102/fw.y);
       float grime=1.-smoothstep(.14,.54,p.y);
       float trans=clamp(.29+aging.r+.53*stain,.28,.82);
       float dark=clamp(.11+.69*aging.r+.73*worn+.43*minerals.b,.08,.87);
       float leaf=1.-smoothstep(.61,1.44,p.y+.49*dark+.27*worn);
       vec3 interior=mix(vec3(.122,.157,.126),vec3(.039,.094,.049),leaf);
       interior*=.52+.42*dark+1.01*worn;
       trans=clamp(trans+.22*(dark-.41)-.11*leaf,.19,.92);
       float hatch=0.;
       if(end){
         float side=abs(fract(p.x)-.5);
         float close=1.-smoothstep(.0,.17,fw.x);
         float door=(1.-smoothstep(.115,.124+fw.x,side))*close*(1.-smoothstep(1.93,2.02,p.y));
         hatch=max(hatch,(1.-smoothstep(.003,.011+fw.x,min(side,abs(side-.117))))*close*step(p.y,2.05));
         hatch=max(hatch,door*(1.-smoothstep(.02,.065+fw.y,abs(p.y-1.94))));
         trans=mix(trans,.81,door);
       }
       vec3 net=mix(interior,film,trans)*(.85+.16*stain+.08*weave);
       // Rolled-up side screens and slight tension variation. No fake
       // illuminated windows, repeated apartment floors or reflective glass.
       float lift=smoothstep(.48,.97,p.y);
       float wrinkle=sin(uv.x*6.28318+.42*worn)*(1.-smoothstep(.07,.48,grad.x));
       vec3 cloth=mix(net,vec3(.058,.145,.107)*(.62+dark),.39*(1.-lift));
       cloth*=.96+.047*wrinkle+.08*dark;
       vec3 brace=mix(cloth,vec3(.478,.514,.492)*bridge,.66);
       float tie=max(hatch*min(1.,.024/fw.x),max(strap,strip*.85));
       film=mix(cloth,brace,tie);
       ridgeSlope=vec2(.036*wrinkle,.04*strip);
       film=mix(film,vec3(.184,.172,.132)*bridge,skirt)*(.76+.24*foot);
       film*=1.-.18*grime*(1.-stain);
       roofGloss=.27;
     }
     float fresnel=.018+.155*pow(rim,3.);
     diffuseColor.rgb=mix(film,sky*.61,fresnel)*(.98-.16*rainGloss);
   } else {
     bool metalRoof=part<64.5;
     bool roller=abs(part-66.)<.5;
     bool deck=abs(part-67.)<.5;
     bool tank=abs(part-68.)<.5;
     bool lid=abs(part-69.)<.5;
     bool shelter=part>69.5;
     vec2 spacing=tank?vec2(4.55,1.72):lid?vec2(4.3,2.3):vec2(1.8,2.42);
     vec2 scale=roller?vec2(4.,.5):1./spacing;
     vec2 uv=p*scale, seam=abs(fract(uv+.5)-.5);
     vec2 freq=fw*scale;
     vec2 rib=(1.-smoothstep(vec2(.002),vec2(.011)+.53*freq,seam))*(1.-smoothstep(vec2(.03),vec2(.35),freq));
     float fine=roller?31.:metalRoof?3.25:5.72;
     float fade=1.-smoothstep(.17,.74,fw.x*fine);
     float ripple=sin(6.283185*p.x*fine)*fade;
     float run=1.-smoothstep(.12,.29,.75*worn+.25*salt);
     float stain=clamp(.64+aging.r+.81*salt,.61,1.18);
     vec3 cladding=source*stain;
     if(tank||lid){
       cladding*=1.-.21*max(rib.x,rib.y);
       if(tank){
         float band=1.-smoothstep(.033,.09+fw.y,abs(p.y-1.05));
         cladding*=1.-.16*band;
         cladding=mix(cladding,vec3(.19,.18,.148),.58*run*(1.-foot));
       }
       roofGloss=.29;
     }else if(deck||shelter){
       vec2 repeatID=vec2(p.x/5.25,p.y/3.32);
       vec2 q=fract(repeatID);
       float bay=smoothstep(.035,.055,q.x)*(1.-smoothstep(.947,.965,q.x));
       float space=bay*smoothstep(.27,.32,q.y)*(1.-smoothstep(.865,.905,q.y));
       if(shelter)space=bay*(1.-smoothstep(2.45,2.67,p.y));
       cladding=mix(cladding,vec3(.065,.079,.088)*stain,space);
     }else{
       vec3 zinc=source*(.966+.075*ripple-.27*rib.x-.08*rib.y);
       float rust=run*(.095+.21*max(rib.y,rib.x));
       cladding=mix(zinc,vec3(.35,.166,.091),rust)*stain;
       ridgeSlope=vec2(.21*ripple,0.);
       roofGloss=.32;
       if(!metalRoof){
         float ledge=smoothstep(.26,.46,p.y);
         cladding=mix(vec3(.293,.292,.27)*stain,cladding,ledge);
         if(roller){
           float x=abs(fract(p.x)-.5);
           float bay=1.-smoothstep(.28,.291+fw.x,x);
           float door=bay*(1.-smoothstep(3.19,3.25+fw.y,p.y));
           float slat=sin(6.28318*p.y*11.)*(1.-smoothstep(.15,.66,fw.y*11.));
           float shade=1.-smoothstep(2.62,3.26,p.y);
           float bead=max(smoothstep(.259,.282,x),smoothstep(3.07,3.18,p.y));
           vec3 gate=vec3(.322,.355,.375)*(.84+.5*aging.r)*(.77+.23*shade+.11*slat);
           cladding=mix(cladding,mix(gate,gate*.35,bead),door);
           ridgeSlope=mix(ridgeSlope,vec2(0.,slat*.20),door);
           vec2 glass=vec2(fract(p.x*12.),p.y-3.85);
           float vent=smoothstep(.022,.08,glass.x)*smoothstep(.0,.12,glass.y)*(1.-smoothstep(.65,.78,glass.y));
           cladding=mix(cladding,vec3(.049,.123,.148)*stain,vent*.85);
         }
       }
     }
     if(!metalRoof&&!lid)cladding*=.68+.32*foot;
     diffuseColor.rgb=cladding*(1.-rainGloss*(.13+.11*damp));
   }
 }else `;
