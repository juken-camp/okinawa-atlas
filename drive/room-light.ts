// Estimated light, never an observation of who is home. Give both leaves
// of a sliding window the same circuit, including at a texture flip.
// Modulate emission inside the room; the metal, RC or screen stays in front.
export const interiorLighting = `
  if(evening>0. && role<4.5 && storey>=0.){
    float house=step(1.5,panel);
    float bayHash=fract(seed*49.34+bayIndex.x*.7638+storey*.431);
    float floorSet=fract(seed*12.791+storey*.349);
    float mixLight=fract(3.69*bayHash+seed+.11*storey);
    float switchID=lamp*.86+.14*floorSet;
    // Some floors of offices are dark after hours. Even the ground
    // floor can be lit on a home. Keep building-specific bulb colours.
    float occupied=smoothstep(.54,.69,switchID+.11*house-.12*(1.-house)*step(.69,floorSet));
    float warm=smoothstep(.32,.78,.33*seed+.67*fract(mixLight*7.43+bayHash*.72)+.16*house);
    vec3 bulb=mix(vec3(.85,.95,1.09),vec3(1.11,.63,.301),warm);
    float roomPower=(.22+.66*mixLight)*occupied*(.70+.33*storeyY);
    float soft=roomLight*(.55+.69*wall.g);
    float falloff=1.-.35*smoothstep(.64,1.,grazing);
    vec3 light=bulb*pane*roomPower*soft*falloff;
    if(hasEntry>.0){
      // Store, apartment, red-tile storefront, office lobby. Porch
      // spill is reflected *by* plaster / painted surfaces and drops
      // away from the light under the eaves. No uniform glowing wall.
      bool lobby=abs(role-2.)<.5;
      bool office=role>3.5;
      bool cafe=abs(role-3.)<.5;
      float dim=(!office&&!lobby && seed<.17)?.14:.72+.25*fract(seed*7.3);
      vec3 led=office?vec3(.92,.94,1.):
        lobby?vec3(1.,.70,.42):cafe?vec3(1.16,.56,.22):vec3(1.,.86,.61);
      float edge=abs(fract(facade.x)-.5);
      float u=edge*(lobby?11.:office?6.2:3.6);
      float v=(facade.y*2.-.831)*3.6;
      float bounce=(1.-smoothstep(.34,.5,edge))*(1.-smoothstep(.04,.24,facade.y*2.-.831));
      float down=bounce/(1.+u*u+v*v);
      float work=clamp((1.-entrySample.a)*2.,0.,1.);
      float luminaire=max(0.,(1.-entrySample.a)*2.-1.);
      float transom=work*(.69+.43*fadeRC*min(1.,wall.g*2.1));
      vec3 entryLight=led*(transom*(lobby?.36:office?.47:.74)*falloff+luminaire*5.35);
      vec3 jamb=(wall*1.19+vec3(.023))*down*(lobby?2.8:1.1)+wall*.091*bounce;
      light=mix(light,dim*(entryLight+led*jamb),hasEntry);
    }else if(!curtain && house>.5){
      // Small return inside a deep gallery. No glow on the AC fan.
      float side=1.-smoothstep(.23,.49,abs(modUV.x-.5));
      float vertical=smoothstep(.13,.57,storeyY);
      light+=bulb*wall*.113*side*vertical*(1.-pane)*roomPower;
    }
    totalEmissiveRadiance+=evening*light;
  }
`;

// A second intersection closer to the window than the back wall. This
// keeps the silhouette behind curtain folds while moving across a room.
// Fade out fine objects when the projected opening is a handful of pixels.
export const roomShading = `
  if(evening>0.){
    float depthOfShelf=.38+.32*shadeID;
    vec2 inRoom=roomUV+drift*depthOfShelf;
    float blur=clamp(footprint*.55,.007,.083);
    float edgeSide=mix(inRoom.x,1.-inRoom.x,step(.52,shadeID));
    float tall=step(.41,fract(shadeID*11.81+seed));
    float bookcase=(1.-smoothstep(.16-blur,.16+blur,edgeSide))*
              (1.-smoothstep(.69-blur,.69+blur,inRoom.y))*tall;
    float counter=(1.-smoothstep(.29-blur,.29+blur,inRoom.y))*
              (1.-smoothstep(.57-blur,.57+blur,edgeSide));
    float objects=max(bookcase,counter)*smoothstep(depthOfShelf,depthOfShelf+.07,depth);
    float detail=1.-smoothstep(.069,.216,footprint);
    float pool=1.-smoothstep(.12,.59,length(vec2(hit.x-.49,hit.y-.87)));
    // Dark floor, occluded reveals and local illumination under the panel.
    roomLight*=mix(.30,1.08,smoothstep(.025,.67,hit.y))*(1.-.14*side);
    roomLight+=.33*pool+.16*ceiling;
    roomLight*=1.-.84*objects*detail;
    if(!curtain && panel>1.5){
      float fabricEdge=smoothstep(.135,.186,abs(projected.x-.5));
      float drape=mix(fabricEdge,1.,step(.46,fabricID));
      float cloth=.63+.22*fold+.097*hit.y;
      roomLight=mix(roomLight,cloth,drape*.77);
    }
  }
`;
