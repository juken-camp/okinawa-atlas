// Draw the same footprint all the way up. Every bay is keyed in facade
// space (not screen/world position), so neither zooming nor turning the
// camera changes the screens, blind heights or wash of the wall.
export const windowBays = `
          float packedFace=floor(facade.z+.5);
          float layoutId=floor(packedFace/262144.);
          float style=floor(mod(packedFace,262144.)/512.);
          float role=mod(style,8.);
          float panel=mod(packedFace,4.);
          vec2 origin=vec2(mod(panel,2.),floor(panel/2.))*.5;
          float seed=fract(floor(mod(packedFace,512.)*.25)*.618034);
          float storey=floor(facade.y*2.);
          float storeyY=fract(facade.y*2.);
          vec2 indexRC=floor(facade.xy*vec2(1.,2.));
          // Each source texture contains two *complete* floors. Vary floor
          // and orientation without sliding an AC unit across a floor joint.
          float mixID=fract(dot(indexRC,vec2(.618033,.41356))+seed*4.53+indexRC.x*indexRC.y*.173);
          float flip=step(.5,mixID);
          float upper=step(.46,fract(mixID*3.78+seed));
          vec2 local=vec2(fract(facade.x),.5*(storeyY+upper));
          local.x=mix(local.x,1.-local.x,flip);
          vec2 coord=origin+.008+.484*local;
          vec2 slope=.484*vec2(1.-2.*flip,1.);
          vec3 wall=textureGrad(atlas,coord,dFdx(facade.xy)*slope,dFdy(facade.xy)*slope).rgb;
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
          vec2 pixel=clamp(fwidth(phase),vec2(.0015),vec2(.13));
          vec2 edgeRC=min(modUV,1.-modUV);
          float lamp=fract(sin(dot(bayIndex,vec2(23.33,8.11))+mod(packedFace,512.))*213.);
          float shadeID=fract(.31*bayIndex.x+.25*seed+.367*storey);
          float sideStrip=abs(fract(facade.x+.5)-.5);
          float fadeRC=1.-smoothstep(.048,.16,length(pixel));
          if(curtain){
            // Brushed aluminium, a deep lintel, split panes, insect screens,
            // and an exposed band of slab below each opening.
            float gap=sliding?.113:ribbon?.026:screen?.075:.006;
            float low=sliding?.22+seed*.068:ribbon?.295:screen?.13:.105;
            float high=frameWall?.929:sliding?.799:.839;
            float edgeX=smoothstep(gap-pixel.x*.45,gap+pixel.x*.65,edgeRC.x);
            float edgeY=smoothstep(low-pixel.y*.45,low+pixel.y*.6,modUV.y)*
                       (1.-smoothstep(high-pixel.y*.6,high+pixel.y*.45,modUV.y));
            float opening=edgeX*edgeY;
            float groove=1.-smoothstep(.004,.012+pixel.y,edgeRC.y);
            float shoulder=1.-smoothstep(.014,.026+pixel.x,sideStrip);
            // Thin, antialiased reveals. Suppress subpixel slats in the distance.
            float axis=sliding?2.:3.;
            float post=abs(fract(modUV.x*axis+.5)-.5);
            float frame=1.-smoothstep(.009,.023+pixel.x*axis,post);
            float bar=abs(modUV.y-(sliding?.657:.724));
            frame=max(frame,(1.-smoothstep(.002,.013+pixel.y*.8,bar))*(frameWall?.3:1.));
            float subEdge=min((edgeRC.x-gap)*1.45,min(modUV.y-low,high-modUV.y));
            frame=max(frame,1.-smoothstep(.009,.021+pixel.y,subEdge));
            frame*=fadeRC;
            vec3 metal=mix(vec3(.049,.065,.075),vec3(.39,.365,.32),step(.53,seed));
            vec3 surround=plaster*(1.-.20*groove-.09*shoulder*fadeRC);
            if(frameWall) surround*=mix(vec3(.39,.43,.47),vec3(.82,.83,.715),seed);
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
            // Occasionally blank a whole bay for a vertical stair core;
            // the index is independent of floor, viewpoint and time.
            float core=step(.83,fract(bayIndex.x*.381+seed*.57))*step(.32,seed)*(1.-showDoor);
            core*=sliding?1.:.72;
            vec3 stair=plaster*(.79-.077*groove-.19*shoulder);
            float slit=(1.-smoothstep(.046,.066+pixel.x,abs(modUV.x-.5)))*edgeY;
            stair=mix(stair,metal*.53,slit*fadeRC);
            wall=mix(wall,stair,core);
            glazingArea=opening*(1.-frame)*(1.-slat)*(1.-core);
            inset=opening*(1.-smoothstep(.0,.074,subEdge))*(1.-core);
          }else if(panel>1.5){
            // Retain the photographed recess and masonry. Tangled balcony
            // planters and ACs should not all be the same colour.
            vec3 plasterCast=mix(vec3(.90,.96,.87),vec3(1.,.95,.85),seed);
            float saturation=mix(.18,.87,fract(.234+seed*4.13));
            wall=mix(vec3(dot(wall,vec3(.26,.65,.09))),wall,saturation)*plasterCast;
            vec2 railing=vec2(1.-smoothstep(.18,.26,modUV.y),smoothstep(.77,.88,modUV.y));
            wall*=.94+.085*shadeID-.17*railing.y+.076*railing.x;
          }else{
            // Leave some rooms screened or shadowed even in a glazed office.
            // Avoid duplicating the exact arrangement of desks down a block.
            float glass=smoothstep(.039,.11,wall.b-wall.r)*(1.-smoothstep(.13,.36,wall.r));
            vec3 tintRoom=mix(vec3(.66,.74,.78),vec3(1.18,1.08,.86),shadeID);
            wall*=mix(vec3(1.),tintRoom*(.68+.46*lamp),glass);
            float roller=smoothstep(.17+lamp*.64,.185+lamp*.64,storeyY)*step(.59,shadeID);
            wall=mix(wall,vec3(.34,.337,.322),roller*glass*.71);
          }
`;
