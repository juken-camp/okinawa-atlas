// Only estimated, street-facing shops use this fitting. Registered storefronts
// have their own mesh. Keep all four entrances on one filtered RGBA read.
export const groundEntry = `
  float entranceId=clamp(role-1.,0.,3.);
  float doorY=clamp(facade.y*2.,0.,1.);
  vec2 doorUV=vec2(.005+.99*st.x,.755-.25*entranceId+.24*doorY);
  vec2 grad=facade.xy*vec2(.99,.48);
  vec2 doorDx=dFdx(grad),doorDy=dFdy(grad);
  bool shop=role==1. && hasEntry>0.;
  float finishID=0.,head=1.,viewSign=1.;
  if(shop){
    // A glazed aluminium front or a canvas awning. Vary the opening
    // without moving the threshold, door centre or outermost uprights.
    finishID=fract(seed*5.4);
    float q=2.*st.x-1.;
    float widthID=fract(seed*8.3);
    float spread=finishID<.43?.28+.13*widthID:.34*widthID-.16;
    // Reverse only these generic, unlettered sets. Keep the original
    // wall orientation for projecting the display behind the glass.
    viewSign=sign(doorDx.x*doorDy.y-doorDx.y*doorDy.x);
    float kit=mod(floor(packedFace*.25),4.);
    float order=1.-2.*step(2.,kit);
    doorUV.x=.5+.495*order*q*(1.-spread*(1.-q*q));
    float slopeU=order*(1.-spread*(1.-3.*q*q));
    doorDx.x*=slopeU;
    doorDy.x*=slopeU;
    // Ease above the fanlights. Apply the analytic derivative to the
    // continuous gradients to exclude atlas jumps from mip selection.
    head=.83+.15*finishID;
    float inv=1./(head-.62);
    float reach=clamp((doorY-.62)*inv,0.,1.);
    float lift=(1.-head)*reach;
    // The two door sets fit between the same opaque posts
    // at x=435..819, beneath the valance at y=66 in the 1254 atlas.
    // Exchange whole sets, including lamps, glass and opaque notices.
    float row=.005+.24*min(1.,doorY+lift*reach);
    bool clearDoor=finishID<.43;
    if(abs(doorUV.x-.5)<.153 && row<.197 && mod(kit,2.)>.5)
      clearDoor=!clearDoor;
    doorUV.y=row+(clearDoor?0.:.75);
    float slopeV=1.+2.*lift*inv;
    doorDx.y*=slopeV;
    doorDy.y*=slopeV;
  }
  vec4 entrySample=textureGrad(entries,doorUV,doorDx,doorDy);
  float displayPower=1.;
  if(shop){
    float aa=.006+.46*pixel.y;
    float lip=smoothstep(head-aa,head+aa,doorY);
    vec3 trim=mix(vec3(.105,.132,.137),plaster*.72,fract(seed*4.73));
    if(doorUV.y<.25){
      // Powder-coated uprights and sill. Compensate the narrower
      // glazed area only in transmission, never on plaster or lamps.
      vec3 coat=mix(vec3(.63,.68,.71),vec3(1.,.94,.84),fract(seed*5.61));
      entrySample.rgb*=mix(vec3(1.),coat,smoothstep(.84,.99,entrySample.a));
      displayPower=1.24;
    }else{
      // Shift only excess cyan. Preserve white folds even at lower mips.
      vec3 dye=entrySample.rgb;
      float cloth=max(0.,min(dye.g,dye.b)-dye.r)*smoothstep(.943,.952,doorUV.y);
      vec3 shift=mix(vec3(.985,-.53,-.82),vec3(.08,-.19,-.04),smoothstep(.46,.89,finishID));
      entrySample.rgb+=shift*cloth;
    }
    entrySample=mix(entrySample,vec4(trim*(.62+.38*lip),1.),lip);
  }
  float shopGlass=(1.-entrySample.a)*2.*smoothstep(.245,.448,entrySample.a);
  if(shop && shopGlass>.02 && grazing<.86 && max(pixel.x,pixel.y)<.094){
    // Intersect a shallow display plane behind the glass. Account for
    // reversed facades. Only the display moves, never the reflection mask.
    vec2 into=vec2(dot(eyePos,cross(viewUp,normalWall)),dot(eyePos,viewUp));
    into.x*=viewSign;
    float depth=.15+.106*fract(seed*7.37);
    vec2 back=vec2((st.x-.5)*2.7,doorY)+into*depth/max(.014,abs(dot(eyePos,normalWall)));
    float side=fract(seed*8.65);
    float x=side<.33?-back.x:side>.67?back.x:abs(back.x);
    float h=(finishID<.43?.326:.23)+.088*fract(seed*6.77);
    float aa=.006+.48*max(pixel.x,pixel.y);
    float stand=smoothstep(.336-aa,.354+aa,x)*(1.-smoothstep(1.083-aa,1.105+aa,x));
    float reveal=smoothstep(.022-aa,.071+aa,back.y)*(1.-smoothstep(h-aa,h+aa,back.y));
    float fade=(1.-smoothstep(.026,.051,aa))*(1.-smoothstep(.54,.86,grazing));
    float shade=stand*reveal*fade*min(shopGlass,1.);
    vec3 wood=mix(vec3(.048,.061,.065),vec3(.175,.091,.031),fract(seed*3.87));
    float rim=smoothstep(h-.028-aa,h-.015+aa,back.y);
    entrySample.rgb=mix(entrySample.rgb,wood+vec3(.22,.15,.09)*rim,.73*shade);
    displayPower*=1.-(.74-.27*rim)*shade;
  }
  wall=mix(wall,entrySample.rgb,hasEntry);
`;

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
      float transom=work*(.69+.43*fadeRC*min(1.,wall.g*2.1))*displayPower;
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
  if(evening>0. || officePane){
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
    // Return skylight from behind the glass, even on the shaded side.
    // Intersect the same shelves used by the lamps. These planes sit
    // behind the cloth and their projected width fades with distance.
    if(officePane && night<1. && hasEntry<=0.){
      float sky=(1.-night)*(1.-.36*evening)*(1.-.33*rainGloss);
      float aperture=.77+.23*fabricID;
      float head=smoothstep(.26,.97,hit.y);
      float lift=(.006+.05*head)*(.59+.41*shadeID)
              +(1.-depth)*(.084*side+.104*ceiling)*(.37+.63*head);
      vec3 lightWall=mix(vec3(.69,.82,.95),vec3(.94,.908,.80),fabricID)*lift;
      float front=smoothstep(.075,.286,inRoom.y)*(1.-smoothstep(.44,.58,edgeSide));
      float rim=smoothstep(.264-blur,.284+blur,inRoom.y)*counter*(1.-bookcase);
      vec3 wood=mix(vec3(.057,.045,.034),vec3(.016,.029,.039),shadeID);
      // Shelves catch light on their return while the back stays shaded.
      float lip=smoothstep(.107-blur,.15+blur,edgeSide);
      float recess=bookcase*smoothstep(.286,.36,inRoom.y)*(1.-lip);
      float finish=.42+.58*smoothstep(.18,.56,fabricID);
      vec3 joinery=wood*(.36+front+.48*head)*(1.-.64*recess)+vec3(.048,.044,.032)*rim;
      vec3 indirect=mix(lightWall,joinery*finish,objects*detail);
      vec3 clothLight=fabric*(.23+.28*clamp(projected.y,0.,1.));
      indirect=mix(indirect,clothLight,covered);
      // Remove part of the light previously inherited from the outer wall.
      // Keep the original transmission mask and Fresnel split.
      room*=1.-.52*sky;
      // Receive the same directional sky occlusion as the plaster.
      // Keep actual bulbs, spill and the reflected street on their own paths.
      reflectedLight.indirectDiffuse+=indirect*tint*(aperture*sky*nearby*pane*(1.-fresnel));
    }
    if(evening>0.){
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
  }
`;
