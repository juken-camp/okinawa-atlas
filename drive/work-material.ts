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
   // Welds and thresholds stay level, salt/dampness follow the ground.
   float above=p.y-wallCoord.z;
   float foot=smoothstep(.03,.87,above);
   float dirtLine=1.-smoothstep(.04,.42,above-.23*salt-.19*aging.r);
   vec3 source=diffuseColor.rgb;
   if(part>70.5) {
     // Real geometry at service entrances. The strip windows see the
     // same sky as the surrounding city, on the same lighting clock.
     bool windowPane=abs(part-72.)<.4;
     bool tube=abs(part-73.)<.4;
     vec3 plate=source;
     if(windowPane){
        vec3 surface=normalize(cross(dFdx(eyePos),dFdy(eyePos)));
        vec3 ray=inverseTransformDirection(reflect(normalize(eyePos),surface),viewMatrix);
        float falloff=1.-abs(dot(normalize(eyePos),surface));
        vec3 weather=textureLod(glazing,domeUV(ray),2.25).rgb;
        float band=fract(.5+floor(p.x*.75)*.315);
        float dirt=clamp(.53*worn+salt,.1,.64);
        vec3 reflected=mix(vec3(.13,.14,.13),weather,smoothstep(-.085,.11,ray.y));
        plate*=.54+.43*dirt+band*.2;
        totalEmissiveRadiance+=reflected*tint*(.115+.09*band+.43*pow(clamp(falloff,.0,1.),4.))*(1.-night*.8);
        glassMask=.88;roughSheet=.265;
     }else if(tube){
        totalEmissiveRadiance+=vec3(1.,.87,.69)*(.06+.94*night+.31*evening);
     }else{
        roughSheet=.63;
        metalSheet=.19;
        if(surfaceReady>.5) {
          Sheet steel=panelAt(5.,p/2.2);
          plate*=clamp(.76+.26*steel.albedo,.42,1.26);
          plate=mix(plate,vec3(.25,.089,.027),.13*steel.oxide);
          ridgeSlope=steel.slope*.073;
          roughSheet=.22+.42*steel.rough;
        }
     }
     diffuseColor.rgb=plate*(.966-.11*rainGloss);
   }else if (part<63.5) {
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
       float skirt=1.-smoothstep(.16,.35,above+.115*salt);
       float strip=(1.-smoothstep(.013,.058+.51*fw.y,abs(p.y-.46)))*min(1.,.102/fw.y);
       float grime=1.-smoothstep(.14,.54,above);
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
     float ripple=sin(6.283185*p.x*fine)*fade*(surfaceReady>.5?.16:1.);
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
           float slat=sin(6.28318*p.y*11.)*(1.-smoothstep(.15,.66,fw.y*11.))*(surfaceReady>.5?.12:1.);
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
     // Each two-layer survey is sampled in local metres. Corrosion,
     // luminance, micro-normal, metal/paint and roughness stay in register.
     if(surfaceReady>.5 && !shelter && !deck) {
       float character=fract(dot(source,vec3(.434,5.246,3.937)));
       float exterior=clamp(.12+.81*character,.21,.88);
       float rainRun=texture2D(concrete,p*vec2(.164,.033)+vec2(.395,.112)).r;
       float fall=clamp(.55+1.7*(rainRun-.17)+.49*(worn-.18),.05,1.);
       if(tank||lid){
         Sheet paint=panelAt(6.,p/vec2(2.,2.65));
         float grit=clamp(paint.oxide*(.53+fall)*exterior,0.,.49);
         float soft=clamp(.74+.32*paint.albedo-.24*grit,.45,1.22);
         cladding*=soft;
         float rim=1.-smoothstep(.07,.075+fw.y,abs(p.y-.61));
         float base=1.-smoothstep(.48,.52+fw.y,p.y);
         if(tank){
           // A chalky base, mineral wash and a dark weld, never a logo.
           float skirt=mix(.68,.83,exterior);
           cladding=mix(cladding,vec3(.116,.207,.226)*paint.albedo,base*skirt);
           cladding*=1.-.11*rim;
           cladding*=.88+.17*fall;
           float rainmark=smoothstep(.39,.49,floor(p.y*1.625)*.43);
           cladding=mix(cladding,vec3(.388,.191,.103),grit*rainmark*.38);
         }
         ridgeSlope=paint.slope*.54;
         roughSheet=.28+.42*paint.rough+grit*.1;
       }else{
         float sheet=metalRoof?7.:character<.24?0.:character<.76?1.:2.;
         float spacing=sheet>6.5?1.12:sheet<.5?2.:sheet<1.5?2.7:2.;
         vec2 meter=roller?vec2(p.x*8.36,p.y):p;
         vec2 pitch=meter/spacing;
         vec2 shift=vec2(character,.28*character);
         Sheet surface=panelAt(sheet,pitch+shift);
         Sheet wornMetal=panelAt(3.,meter/vec2(1.81,2.94)+shift);
         float lower=1.-smoothstep(.42,1.34,above+.51*rainRun);
         float age=clamp(exterior*fall*(.07+.85*wornMetal.oxide)+.16*lower,0.,.84);
         float gate=0.;
         if(roller){
           float w=abs(fract(p.x)-.5);
           gate=(1.-smoothstep(.256,.28+fw.x,w))*(1.-smoothstep(3.06,3.18+fw.y,p.y));
           Sheet shutter=panelAt(4.,meter/1.9);
           surface.slope=mix(surface.slope,shutter.slope,gate);
           surface.oxide=mix(surface.oxide,shutter.oxide,gate);
           surface.rough=mix(surface.rough,shutter.rough,gate);
           surface.albedo=mix(surface.albedo,shutter.albedo,gate);
           age=clamp(age+.17*shutter.oxide*gate,0.,.9);
         }
         float stain=clamp(.25*surface.oxide+age+.35*wornMetal.oxide*exterior,.0,.65);
         float glaze=clamp(.11+(.91+.19*age)*surface.albedo,.44,1.43);
         vec3 finish=cladding*mix(glaze,1.,.23*gate)*mix(.89+.12*wornMetal.albedo,1.,.92*gate);
         stain*=1.-.71*gate;
         cladding=mix(finish,mix(finish*.42,vec3(.32,.127,.054),.36),stain);
         if(!metalRoof)cladding*=.83+.20*fall;
         ridgeSlope=mix(surface.slope,wornMetal.slope,.12*age)*(.64+.16*gate);
         float metal=surface.metal*(1.-gate)*(1.-age);
         metalSheet=metal*(metalRoof?.46:.24);
         roughSheet=clamp(.095+.76*surface.rough+.10*age,.21,.92);
       }
     }
     if(tank){
        float joint=1.-smoothstep(.012,.039+fw.y,abs(p.y-.017));
        float concreteBand=1.-smoothstep(-.052,.003+fw.y,p.y);
        float granules=clamp(.58+1.08*aging.r+.37*minerals.g,.42,1.34);
        float groove=1.-smoothstep(.003,.009+fw.x,abs(fract(p.x/2.6+.5)-.5));
        vec3 wallBase=mix(vec3(.235,.233,.205),vec3(.109,.119,.091),run*.55);
        cladding=mix(cladding,wallBase*granules*(1.-.21*groove),concreteBand);
        cladding*=1.-.59*joint;
        roughSheet=mix(max(.34,roughSheet),.93,concreteBand);
        ridgeSlope=mix(ridgeSlope,vec2(0.,.28*joint),concreteBand);
     }
     if(!metalRoof&&!lid) {
        cladding*=.71+.29*foot;
        cladding*=1.-dirtLine*(.21+.28*damp);
        cladding=mix(cladding,cladding*vec3(.59,.65,.398),.57*run*dirtLine);
     }
     diffuseColor.rgb=cladding*(1.-rainGloss*(.13+.11*damp));
   }
 }else `;
