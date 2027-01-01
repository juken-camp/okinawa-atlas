import { returnMask } from "./office-return.ts";
import { bayAddress } from "./window-address.ts";

// Draw the same footprint all the way up. Every bay is keyed in facade
// space (not screen/world position), so neither zooming nor turning the
// camera changes the screens, blind heights or wash of the wall.
export const windowBays = `
          float packedFace=floor(facade.z+.5);
          bool galleryRC=packedFace>=2097152.;
          float layoutId=mod(floor(packedFace/262144.),8.);
          float style=floor(mod(packedFace,262144.)/512.);
          float role=mod(style,8.);
          float panel=mod(packedFace,4.);
          float seed=fract(floor(mod(packedFace,512.)*.25)*.618034);
          float storey=floor(facade.y*2.);
          float storeyY=fract(facade.y*2.);
          vec2 indexRC=floor(facade.xy*vec2(1.,2.));
          vec2 st=vec2(fract(facade.x),storeyY);
          bool gallery=galleryRC;
          ${bayAddress}
          vec2 slope=vec2(slopeX,.484);
          vec2 wallDx=dFdx(facade.xy), wallDy=dFdy(facade.xy);
          vec2 du=wallDx*slope, dv=wallDy*slope;
          // Anisotropic lookups across an atlas jump can return the
          // neighbouring storey's average alpha in 2x2 blocks. Derive the
          // mip from the continuous wall at this sliver of frame only.
          float span2=1024.*1024.*max(dot(du,du),dot(dv,dv));
          bool frameEdge=frameDistance>=0. && frameDistance*frameDistance<6.76*span2;
          vec4 baySample=frameEdge
            ? textureLod(atlas,coord,.5*log2(max(1.,.70*span2)))
            : textureGrad(atlas,coord,du,dv);
          vec3 wall=baySample.rgb;
          float showDoor=step(.5,role)*(1.-step(4.5,role))*step(abs(floor(facade.x)-floor(style/8.)),.1);
          float hasEntry=showDoor*(1.-smoothstep(.48,.5,facade.y));
          // Work in linear colour. Sunbleached render, biscuit-coloured
          // aggregate, and returned blue skylight in recessed galleries.
          float bond=fract(seed*6.112);
          vec3 plaster=mix(vec3(.51,.49,.425),vec3(.84,.82,.764),bond);
          plaster=mix(plaster,vec3(.53,.56,.57),.66*smoothstep(.7,1.,seed));
          float glazingArea=0.;
          float inset=0.;
          bool curtain=layoutId>1.5 && abs(layoutId-5.)>.5;
          bool ribbon=abs(layoutId-2.)<.5;
          bool frameWall=abs(layoutId-3.)<.5;
          bool sliding=abs(layoutId-4.)<.5;
          bool screen=layoutId>5.5;
          vec2 bayCount=vec2(curtain?(sliding?3.:2.):3.,2.);
          vec2 phase=facade.xy*bayCount;
          vec2 bayIndex=floor(phase);
          vec2 modUV=fract(phase);
          vec2 sash=modUV;
          float facing=1.;
          vec2 pixel=clamp(fwidth(phase),vec2(.0015),vec2(.13));
          vec2 edgeRC=min(modUV,1.-modUV);
          float lamp=fract(sin(dot(bayIndex,vec2(23.33,8.11))+mod(packedFace,512.))*213.);
          float shadeID=fract(.31*bayIndex.x+.25*seed+.367*storey);
          float sideStrip=abs(fract(facade.x+.5)-.5);
          float fadeRC=1.-smoothstep(.048,.16,length(pixel));
          // Distance to a sill end and signed distance *below* its lip.
          // A return without a sill has no such source. Illustrative only.
          vec2 spout=vec2(1.);
          float renderMask=1.;
          // On an unmarked return, keep the ground-floor pane, podium
          // and AC fixings. The upper column uses an existing stair screen.
          bool landing=role==0. && storey>.5 && bayIndex.x+1.==floor(style/8.);
          if(curtain||landing){
            // Brushed aluminium, a deep lintel, split panes, insect screens,
            // and an exposed band of slab below each opening.
            float gap=sliding?.113:ribbon?.026:screen?.075:.006;
            float low=sliding?.22+seed*.068:ribbon?.295:screen?.13:.105;
            float high=frameWall?.929:sliding?.799:.839;
            ${returnMask}
            float edgeX=smoothstep(gap-pixel.x*.45,gap+pixel.x*.65,edgeRC.x);
            float edgeY=smoothstep(low-pixel.y*.45,low+pixel.y*.6,modUV.y)*
                       (1.-smoothstep(high-pixel.y*.6,high+pixel.y*.45,modUV.y));
            float opening=edgeX*edgeY;
            // Occasionally blank a whole bay for a vertical stair core;
            // the index is independent of floor, viewpoint and time.
            float core=landing?1.:step(.83,fract(bayIndex.x*.381+seed*.57))*step(.32,seed)*(1.-showDoor);
            // Inferred RC reveals. Keep the exterior cut fixed and intersect
            // a recessed sash plane, using the wall's own metre-to-UV scale.
            // The door, front louvres and exposed concrete stay in place.
            float clearArea=opening;
            vec3 lining=vec3(0.);
            if(wallCoord.z>.5 && core<.5 && storey>=0. && (showDoor<.5 || storey>.5)){
              facing=sign(wallDx.x*wallDy.y-wallDx.y*wallDy.x);
              if(opening>0. && fadeRC>0.){
                float setback=(frameWall&&!upperReturn?.047:sliding?.156:.111)+.058*seed;
                vec3 across=cross(normalWall,eyePos);
                vec2 reach=wallDx*dot(across,eyeDy)-wallDy*dot(across,eyeDx);
                float scale=setback/69./max(1.e-15,abs(dot(eyePos,wallArea)));
                vec2 shift=clamp(reach*bayCount*scale,vec2(-.31),vec2(.31))*fadeRC;
                sash+=shift;
                vec2 inside=min(sash-vec2(gap,low),vec2(1.-gap,high)-sash);
                vec2 visible=min(vec2(edgeX,edgeY),
                    smoothstep(-.45*pixel,vec2(.65,.60)*pixel,inside));
                clearArea=visible.x*visible.y;
                // The first side reached by a ray is the visible return.
                // The underside of a lintel receives less sky than the sill.
                vec2 rim=clamp(-inside/max(abs(shift),pixel),0.,1.);
                // Select head vs sill only where that plane is visible.
                // A level ray crossing the horizon must not recolour a jamb.
                float vertical=smoothstep(.0,.05,rim.y-rim.x);
                float sky=mix(.74,2.*sash.y>low+high?.48:1.,vertical);
                lining=plaster*vec3(.94,.97,1.)*(.59+.41*max(rim.x,rim.y))*sky;
              }
            }
            spout=vec2(edgeRC.x-gap,low-.036-modUV.y);
            renderMask=1.-opening;
            float groove=1.-smoothstep(.004,.012+pixel.y,edgeRC.y);
            float shoulder=1.-smoothstep(.014,.026+pixel.x,sideStrip);
            // Thin, antialiased reveals. Suppress subpixel slats in the distance.
            float axis=(sliding||upperReturn)?2.:3.;
            float post=abs(fract(sash.x*axis+.5)-.5);
            float frame=1.-smoothstep(.009,.023+pixel.x*axis,post);
            float bar=abs(sash.y-(sliding?.657:upperReturn?.694:.724));
            frame=max(frame,(1.-smoothstep(.002,.013+pixel.y*.8,bar))*(frameWall?.3:1.));
            float subEdge=min((min(sash.x,1.-sash.x)-gap)*1.45,min(sash.y-low,high-sash.y));
            frame=max(frame,1.-smoothstep(.009,.021+pixel.y,subEdge));
            frame*=fadeRC;
            vec3 metal=mix(vec3(.049,.065,.075),vec3(.39,.365,.32),step(.53,seed));
            vec3 surround=plaster*(1.-.20*groove-.09*shoulder*fadeRC);
            if(frameWall&&!upperReturn) surround*=mix(vec3(.39,.43,.47),vec3(.82,.83,.715),seed);
            // Coping/cill returns give the sill a lit upper edge and the
            // soffit and inside of the reveal a cool occluded falloff.
            float sill=(1.-smoothstep(.003,.024+pixel.y,abs(modUV.y-low+.019)))*edgeX;
            float hood=(1.-smoothstep(.004,.075+pixel.y,abs(modUV.y-high-.035)))*edgeX;
            surround*=1.+.31*sill*fadeRC-.22*hood;
            surround*=1.-.21*(1.-smoothstep(0.,.067+pixel.x,abs(edgeRC.x-gap)))*edgeY;
            vec3 glass=mix(vec3(.021,.037,.044),vec3(.049,.104,.132),shadeID);
            glass*=mix(.52,1.,smoothstep(.015,.21,high-modUV.y));
            // Slight vertical colour change on heat-absorbing glass.
            glass+=vec3(.005,.013,.026)*modUV.y;
            vec3 openingColor=mix(glass,metal,frame);
            wall=mix(surround,openingColor,opening);
            wall+=(lining-openingColor)*(opening-clearArea);
            float slat=0.;
            if(screen) {
              float screenPart=step(.47,fract(.71*bayIndex.x+seed));
              float slatPitch=modUV.x*16.;
              float louver=1.-smoothstep(.157,.257,abs(fract(slatPitch)-.5));
              float slatVisible=1.-smoothstep(.29,.81,pixel.x*16.);
              slat=mix(.44,louver,slatVisible)*screenPart*opening;
              float cut=1.-smoothstep(.064,.18,abs(modUV.y-.535));
              wall=mix(wall,plaster*(.665+.21*cut),.97*slat);
            }
            // The RC wall of the staircase is opaque. Keep the
            // ventilation screen recessed within the edge of the slab.
            vec3 stair=plaster*(.93-.077*groove-.19*shoulder);
            if(core>.5) {
              vec2 panelUV=vec2((modUV.x-.5)*(sliding?2.24:3.15),modUV.y*1.39-.195);
              float lip=min(.5-abs(panelUV.x),min(panelUV.y,1.-panelUV.y));
              float edgeBlur=min(.13,max(pixel.x*2.,pixel.y));
              float slit=smoothstep(-edgeBlur,edgeBlur,lip);
              renderMask=1.-slit;
              spout=vec2((abs(panelUV.x)-.5)/(sliding?2.24:3.15),-panelUV.y/1.39-.024);
              float ledge=(1.-smoothstep(.006,.026+edgeBlur,abs(lip+.027)))*fadeRC;
              stair*=1.-.21*ledge;
              // A 0.4 m flower-block, the same four-lobed aperture as
              // the close-up Blender model. Oblique views see its return.
              vec2 freq=vec2(3.,6.);
              vec2 brick=fract((panelUV+vec2(.5,0.))*freq)-.5;
              float blur=min(.5,max(pixel.x*8.,pixel.y*8.));
              float gate=1.-smoothstep(.108,.51,blur);
              float petal=brick.x*brick.y/max(.0001,dot(brick,brick));
              float cutEdge=length(brick)-.4125+.8*petal*petal;
              float hole=1.-smoothstep(-.017-blur*.34,.021+blur*.39,cutEdge);
              float bevel=1.-smoothstep(.0,.046+blur*.29,abs(cutEdge));
              vec2 slant=vec2(dot(eyePos,cross(viewUp,normalWall)),dot(eyePos,viewUp));
              vec2 back=brick+.31*slant/max(.001,abs(dot(normalWall,eyePos)));
              float through=1.-smoothstep(.187,.361+blur*.26,length(back));
              vec3 cement=plaster*(.91-.13*gate*bevel*(1.+brick.y*2.));
              vec3 returns=mix(cement*vec3(.49,.50,.52),vec3(.073,.081,.084),through);
              vec3 fretwork=mix(cement,returns,mix(.35,hole,gate));
              float entry=step(.42,fract(seed*7.86+bayIndex.x*.12));
              float blades=sin(122.*panelUV.y)*gate;
              vec3 vent=mix(metal*(.49+.115*blades),fretwork,entry);
              vent*=.48+.52*smoothstep(-.01,.09,lip);
              stair=mix(stair,vent,slit);
            }
            wall=mix(wall,stair,core);
            if(landing)baySample.a=1.;
            glazingArea=clearArea*(1.-frame)*(1.-slat)*(1.-core);
            inset=clearArea*(1.-smoothstep(.0,.074,subEdge))*(1.-core);
          }else if(panel>1.5){
            // Most of the gallery photograph is shaded or fitted out.
            if(role<4.5) renderMask=.21*smoothstep(.88,.97,storeyY);
            // Retain the photographed recess and masonry. Tangled balcony
            // planters and ACs should not all be the same colour.
            vec3 plasterCast=mix(vec3(.90,.96,.87),vec3(1.,.95,.85),seed);
            float saturation=mix(.18,.87,fract(.234+seed*4.13));
            wall=mix(vec3(dot(wall,vec3(.26,.65,.09))),wall,saturation)*plasterCast;
            if(openBay) wall*=.71+.29*smoothstep(.04,.32,storeyY);
            vec2 railing=vec2(1.-smoothstep(.18,.26,modUV.y),smoothstep(.77,.88,modUV.y));
            wall*=.94+.085*shadeID-.17*railing.y+.076*railing.x;
          }else{
            if(role<4.5) {
              // Sills in the two office sheets. Use the addressed strip,
              // including its reversal, not a mark through the centre AC.
              if(panel<.5){
                float px=1024.*coord.x;
                float slot=step(190.,px)+step(340.,px);
                float mid=98.+162.*slot-2.*step(1.5,slot);
                float upper=step(.25,coord.y);
                spout=vec2((abs(px-mid)-65.)/165.,.188+.03*upper-storeyY);
                // Keep the unit casing and the full run of its riser clear.
                float unit=upper*(1.-smoothstep(.204,.232,storeyY));
                renderMask=1.-unit*(1.-smoothstep(38.,44.,abs(px-108.)));
                renderMask*=smoothstep(6.,10.,min(abs(px-181.),min(px-8.,504.-px)));
              }else{
                spout=vec2(edgeRC.x-.056,.071-storeyY);
                renderMask=.57;
              }
            }
            // Leave some rooms screened or shadowed even in a glazed office.
            // Avoid duplicating the exact arrangement of desks down a block.
            float glass=smoothstep(.039,.11,wall.b-wall.r)*(1.-smoothstep(.13,.36,wall.r));
            vec3 tintRoom=mix(vec3(.66,.74,.78),vec3(1.18,1.08,.86),shadeID);
            wall*=mix(vec3(1.),tintRoom*(.68+.46*lamp),glass);
            float roller=smoothstep(.17+lamp*.64,.185+lamp*.64,storeyY)*step(.59,shadeID);
            wall=mix(wall,vec3(.34,.337,.322),roller*glass*.71);
          }
`;
