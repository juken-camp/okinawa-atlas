import type { StoreKind } from "./store-survey.ts";

// Stock selection is illustrative. Do not invent a shop for an unknown
// building. Only the registered usage selects a set of interior cues.
const stock: Partial<Record<StoreKind, number>> = {
  local: 1,
  market: 2,
  pharmacy: 3,
  book: 4,
  linen: 5,
  cafe: 6,
  meal: 10,
  food: 10,
  soba: 10,
  noodle: 10,
  bread: 7,
  treat: 7,
  fruit: 8,
  bar: 9,
  pub: 9,
};

export const roomFor = (kind: StoreKind) => stock[kind] ?? 0;

// Registered uses without a photographed stock cell. A negative value is
// disjoint from the existing positive cells and zero (no known interior).
const service: Partial<Record<StoreKind, number>> = {
  shops: 1, barber: 2, bank: 3, post: 4,
  dive: 5, gift: 6, flower: 7, dry: 8,
};
export function serviceRoom(kind: StoreKind, seed: number) {
  const room = service[kind];
  // Same value on all six vertices of all four panes. The fractional
  // decoration key stays well away from an integer, even under perspective.
  return room ? -(room + 0.125 + ((seed >>> 19) & 63) / 128) : 0;
}

// One shared metre frame across the four panes, including the 69 mm door
// setback. Same a,b,c / a,c,d winding as Batch.quad().
export function displayPane(
  out: number[],
  a: number,
  b: number,
  top: number,
  half: number,
  door: boolean,
  room: number,
) {
  const w = door ? -half : half;
  for (const [x, y] of [
    [a, 0.035],
    [b, 0.035],
    [b, top],
    [a, 0.035],
    [b, top],
    [a, top],
  ]) {
    out.push(x, y, w, room);
  }
}

// Analytic interior mapping. Fixed-sized goods, aisles, end panels, a
// luminous ceiling and its broad reflection in the floor. Coordinates
// x/y/z are facade right, up, and INTO the building. Only the nearest
// hit is sampled. No transparent sorting, depth capture or render target.
export const storeInterior = /* glsl */ `
uniform sampler2D stockDisplay;
varying vec4 storePos;
vec3 showStock(vec2 uv, float cell, float mip){
  vec2 tile=vec2(mod(cell,4.),floor(cell*.25));
  float pad=(.8+.68*exp2(mip))/float(textureSize(stockDisplay,0).x/4);
  vec2 tc=clamp(uv,vec2(pad),vec2(1.-pad));
  return textureLod(stockDisplay,(tile+tc)*vec2(.25,1./3.),mip).rgb;
}
// Cards are attached to the outer windows, never on the moving view
// or in the door opening. Etched stripes help distinguish glass from
// product shelving. The opacity reduces the reflected component.
vec4 shopDecal(float footprint) {
  float k=floor(storePos.w);
  float seed=fract(storePos.w);
  float w=abs(storePos.z);
  float s=abs(storePos.x);
  float signX=sign(storePos.x);
  float ramp=clamp(footprint*.55,.003,.28);
  bool grocery=k<3.||k==8.;
  bool modern=grocery||k<=5.;
  float edge=abs(storePos.y-(modern?.89:.78));
  float frost=1.-smoothstep(.069-ramp,.069+ramp,edge);
  float fine=1.-smoothstep(.009-ramp,.009+ramp,abs(edge-.105));
  vec3 etch=mix(vec3(.65,.694,.643),vec3(.085,.295,.257),modern?.29:0.);
  vec4 ink=vec4(etch,max(frost*(modern?.64:.19),fine*.55));
  if(storePos.z<0.) {
    // Safety mark on each leaf of the glazed sliders.
    float reach=abs(s-.233);
    float t=1.-smoothstep(.046-ramp,.046+ramp,max(reach,abs(storePos.y-1.465)*.26));
    return mix(ink,vec4(.63,.699,.663,.97),t);
  }
  float stand=w-s;
  if(w<1.79||!(grocery||k==6.||k==7.)) return ink;
  // The metre coordinate system extends across all panes. Keep the
  // signs centred between the uprights, even in wide shop windows.
  float aisle=w-min(.968,.478*w);
  float bays=max(1.,floor(aisle/1.44+.5));
  float unit=aisle/bays;
  float bay=floor(stand/unit);
  if(bay>=bays||bay>0.&&(!grocery||signX>0.||bay!=1.)) return ink;
  if(!grocery&&signX*(seed<.4?-1.:1.)>0.) return ink;
  float cell=k==7.?10.:k==6.?9.:k==8.?8.:signX>0.?11.:bay>0.?9.:k==1.?10.:8.;
  vec2 size=vec2(.562,.8)*mix(.87,1.,fract(seed*3.9+signX*.25));
  vec2 delta=vec2(stand-(bay+.5)*unit,storePos.y-1.486);
  vec2 rim=abs(delta)-.5*size;
  float border=max(rim.x,rim.y);
  if(border<ramp){
    vec2 uv=delta/size*vec2(.70,1.)+.5;
    uv.x=.5-signX*(uv.x-.5);
    float mip=clamp(log2(max(.5,footprint*246./size.y)),0.,4.);
    vec3 poster=showStock(uv,cell,mip);
    vec3 paper=mix(poster,vec3(.82,.826,.781),smoothstep(-.021-ramp,-.021+ramp,border));
    return mix(ink,vec4(paper,1.),1.-smoothstep(-ramp,ramp,border));
  }
  return ink;
}
float ceilingStrip(vec2 p, float soft){
  vec2 d=abs(fract((p+.2)/vec2(1.92,1.6))-.5);
  return 1.-smoothstep(0.,soft,max(d.x-.311,d.y-.061));
}
// A second family of rooms for services and smaller shops. All dimensions
// are illustrative. Keep daylight in front of the counter distinct from
// the reflection on the glass. Sample only unlettered regions of the door
// atlas, including in an area where stockDisplay has never been requested.
vec3 serviceInterior(sampler2D doors, vec3 ray, vec3 outward, float footprint) {
  float kind=floor(-storePos.w);
  float seed=floor(fract(-storePos.w)*128.+.5)/128.;
  bool retail=kind==1.||kind==6.;
  bool salon=kind==2., bank=kind==3., desk=bank||kind==4.;
  bool diving=kind==5., gift=kind==6., plants=kind==7., laundry=kind==8.;
  float width=abs(storePos.z)+.19;
  float high=2.59+.35*seed, depth=3.37+1.43*seed;
  vec2 slope=vec2(dot(cross(vec3(0.,1.,0.),outward),ray),ray.y)/max(.041,-dot(ray,outward));
  vec2 origin=storePos.xy-slope*(storePos.z<0.?.069:0.);
  vec2 dir=step(vec2(0.),slope)*2.-1.;
  vec2 inv=dir/max(abs(slope),vec2(1.e-5));
  vec2 spans=(vec2(dir.x*width,dir.y>0.?high:0.)-origin)*inv;
  float z=min(min(spans.x,spans.y),depth);
  // Intersect a solid counter with visible top and end grain. The
  // opening always clears the two actual door leaves.
  float aisle=min(.968,.478*abs(storePos.z))+.26;
  float front=(desk||salon?1.83:.71)+seed*.75;
  float height=(plants?.58:desk?1.01:.78)+.24*seed;
  float cap=(height-origin.y)*inv.y;
  float a=slope.y<0.?max(front,cap):front;
  float b=slope.y<0.?front+.55:min(front+.55,cap);
  float end=(dir.x*aisle-origin.x)*inv.x;
  if(abs(origin.x+a*slope.x)<aisle)a=max(a,end);
  bool unit=width>aisle+.38&&a<min(b,z);
  if(unit)z=a;
  vec3 p=vec3(origin+slope*z,z);
  float blur=clamp(footprint*(.62+.13*z)/max(.34,-dot(ray,outward)),.004,.29);
  float detail=1.-smoothstep(.06,.195,blur);
  vec3 warm=vec3(1.,.84,.66);
  vec3 led=mix(vec3(.87,.96,1.),warm,salon||gift?.82:.14+.35*seed);
  float roomEdge=min(depth-z,width-abs(p.x));
  if(!unit&&z==spans.y){
    float ao=.52+.48*smoothstep(.0,.43,roomEdge);
    vec2 q=p.xz+vec2(seed,seed*.53);
    if(slope.y>0.)return led*(ao*.23+1.38*ceilingStrip(q,blur)*detail);
    vec2 joint=abs(fract(q*1.54)-.5);
    float tile=1.-smoothstep(.474-blur,.50+blur,max(joint.x,joint.y));
    vec2 reflected=q+vec2(slope.x,1.)*high/max(.075,-slope.y);
    float shine=ceilingStrip(reflected,.23)*(1.-smoothstep(depth-1.,depth,reflected.y));
    vec2 toe=vec2(aisle-abs(p.x),abs(p.z-front-.275)-.275);
    float contact=smoothstep(.015,.317,length(max(toe,vec2(0.))));
    return led*(.18+.063*tile+.14*shine)*ao*(.41+.59*contact);
  }
  bool side=z==spans.x;
  float u=(unit&&z==end||side)?p.z:p.x+width;
  u+=seed*.83;
  float occlusion=.55+.45*smoothstep(.025,.32,p.y);
  float reveal=unit?1.:side?.67:.87;
  if(unit&&z==cap)return (retail?vec3(.282,.222,.162):led*(desk?.48:.32))*(.77+.36*seed);
  // A section is fixed in the room, independent of camera angle and LOD.
  bool goods=!(desk||laundry||salon||diving);
  float pitch=(salon?1.68:goods?1.39:2.22)*(.87+.44*seed);
  float bay=u/pitch, id=fract(floor(bay)*.381966+seed);
  float x=abs(fract(bay)-.5);
  // The two sides of a bay meet on the same narrow stile. Its colour
  // must not depend on the selected crop or bay id, even at grazing angles.
  float seam=1.-smoothstep(0.,clamp(.71*blur/pitch,.012,.061),.5-x);
  vec3 stile=vec3(.088,.096,.099)*occlusion*reveal;
  float shade=(.73+.45*id)*occlusion*reveal;
  vec3 oak=mix(vec3(.32,.154,.061),vec3(.166,.093,.064),seed);
  vec3 finish=desk?bank?vec3(.058,.18,.165):vec3(.44,.128,.061):
              diving?vec3(.03,.175,.212):salon||gift?oak:vec3(.162,.204,.23);
  // A single texture fetch. Rectangles in entrances.webp are shelves,
  // shrubs, timber, tiles or interiors. No posters, lettering or branding.
  bool foliage=plants||gift&&id>.55;
  vec4 rect;
  if(foliage)rect=unit?vec4(1069.,664.,1214.,759.):
                     id>.53?vec4(692.,733.,810.,929.):vec4(51.,736.,170.,931.);
  else if(goods&&unit)rect=id>.57?vec4(448.,169.,520.,225.):vec4(722.,199.,801.,269.);
  else if(goods)rect=id<.20?vec4(448.,172.,519.,279.):
              id<.47?vec4(724.,116.,799.,269.):id<.71?vec4(446.,119.,521.,281.):
              id<.865?vec4(844.,169.,896.,283.):vec4(446.,142.,517.,258.);
  else if(unit)rect=salon?vec4(126.,713.,171.,793.):vec4(274.,378.,438.,452.);
  else rect=salon&&id>.44?vec4(292.,733.,395.,854.):
            id<.27?vec4(555.,428.,600.,584.):id>.75?vec4(459.,1058.,513.,1210.):
            vec4(546.,1054.,608.,1217.);
  vec2 uv=vec2(fract(bay),clamp(p.y/(unit?height:2.37),0.,1.));
  if(id>.5)uv.x=1.-uv.x;
  vec2 px=mix(rect.xy,rect.zw,vec2(uv.x,1.-uv.y));
  // A pane of blue privacy film is baked into the photograph below
  // the left-hand lamp. Finish the bay with the unobstructed low shelf.
  float join=0., lamp=0.;
  if(retail&&!unit&&!foliage&&rect.x<600.){
    float down=px.y-218.;
    join=1.-smoothstep(.6,1.34+blur*63.,abs(down));
    if(down>0.){
      px=vec2(mix(728.,797.,uv.x),mix(195.,267.,down/(rect.w-218.)));
      lamp=1.;
    }
  }
  float mip=clamp(log2(max(1.,blur*(unit?89.:61.)))-.22,0.,3.);
  vec3 surface=textureLod(doors,vec2(px.x,1254.-px.y)/1254.,mip).rgb;
  surface*=vec3(1.)+lamp*vec3(1.53,1.27,.89);
  if(unit){
    float trim=smoothstep(height-.083-blur,height-.035+blur,p.y);
    vec3 panel=goods?surface*(foliage?1.05:3.34):finish*(.48+surface.r*1.92);
    float skirting=smoothstep(.06-blur,.10+blur,p.y);
    panel*=skirting*(1.-.57*(1.-smoothstep(.015,.054+blur,abs(p.y-height+.132))));
    if(z==end)panel=finish*.63;
    vec3 edge=retail?vec3(.236,.183,.127):led*.46;
    return mix(mix(panel*shade,stile,seam),edge*occlusion*reveal,trim);
  }
  vec3 wall=surface*(salon?1.54:1.92);
  if(goods)wall=mix(surface*(foliage?1.11:2.87),vec3(.132,.091,.063),join);
  else if(salon){
    float frame=max(x-.243-id*.078,abs(p.y-1.535)*.58-.355);
    float mirror=1.-smoothstep(-blur,blur,frame);
    wall=mix(oak*(.47+.53*p.y),wall+vec3(.031,.046,.058),mirror);
    wall+=warm*(.45+id*.63)*(1.-smoothstep(.014,.034+blur,abs(frame+.014)))*detail;
  }else if(diving){
    // A short group of rental cylinders rests on a low rack. Keep the
    // width in metres, with a gap before the next display.
    float count=3.+floor(id*2.9), run=count*.238;
    float rail=fract(bay)*pitch-(pitch-run)*(.17+.66*id);
    float bounds=max(-rail,rail-run);
    float aa=clamp(.46*blur,.005,.055);
    float deck=.362+.103*id;
    float stand=1.-smoothstep(-aa,aa,max(bounds-.072,p.y-deck-.008));
    vec3 base=mix(finish*.64,vec3(.232,.243,.226),smoothstep(deck-.059,deck-.028,p.y));
    wall=mix(wall,base,stand);
    float cell=rail/.238;
    float col=fract(floor(cell)*.618+seed+id*.73);
    float dx=(fract(cell)-.5)*.238, y=p.y-deck;
    float h=.602+.124*col;
    float radius=.094-.055*smoothstep(h-.076,h,y);
    float shell=max(abs(dx)-radius,max(-y,y-h));
    float valve=max(abs(dx)-.026,abs(y-h-.035)-.046);
    float silhouette=max(bounds,min(shell,valve));
    float bands=smoothstep(.014,.036+aa,min(abs(y-.175),abs(y-h+.152)));
    float light=.46+.53*max(0.,1.-10.4*abs(dx+.021));
    vec3 alloy=mix(vec3(.123,.253,.295),vec3(.746,.747,.71),col);
    vec3 paint=alloy*light*(.36+.64*bands)*smoothstep(.02,.058,y);
    if(y>h)paint=vec3(.328,.239,.129);
    wall=mix(wall,paint,(1.-smoothstep(-aa,aa,silhouette))*detail);
  }else if(laundry){
    float period=.176;
    float f=fract(u/period)-.5;
    float col=fract(floor(u/period)*.618+seed);
    float grip=abs(p.y-1.26-col*.059);
    float rounded=smoothstep(.505,.635,grip);
    float item=(1.-smoothstep(.31,.449,abs(f)+rounded*.71))*detail;
    vec3 dye=mix(finish,vec3(.658,.701,.709),col);
    float belt=.5+.5*smoothstep(.073,.115,abs(grip-.31));
    wall=mix(wall,dye*belt*(1.-1.65*abs(f+.025)),item);
  }else{
    wall=mix(wall,led*.266,.22);
    float band=abs(p.y-(1.77+seed*.31));
    wall=mix(wall,finish,1.-smoothstep(.13-blur,.142+blur,band));
    float rail=1.-smoothstep(.02,.05+blur,abs(band-.185));
    wall+=rail*led*(.36+.55*id)*detail;
  }
  return mix(mix(wall*shade,stile,seam),led*.31*reveal,smoothstep(2.23,2.43,p.y));
}
vec3 storeInteriorRay(vec3 ray, vec3 outward, float footprint){
  float kind=floor(storePos.w);
  float run=abs(storePos.z)+.36;
  float z0=storePos.z<0. ? .069 : 0.;
  float decor=fract(storePos.w);
  float width=run;
  bool warm=kind==6.||kind==9.||kind==7.||kind==10.;
  float deep=warm ? 3.98 : 5.37;
  float high=warm ? 2.62 : 2.84;
  vec3 side=cross(vec3(0.,1.,0.),outward);
  vec3 d=vec3(dot(side,ray),ray.y,max(.033,-dot(outward,ray)));
  vec3 o=vec3(storePos.xy,z0);
  vec2 signXY=step(vec2(0.),d.xy)*2.-1.;
  vec2 inv=signXY/max(abs(d.xy),vec2(.00001));
  float tx=(signXY.x*width-o.x)*inv.x;
  float ty=((d.y<0.?0.:high)-o.y)*inv.y;
  float tz=(deep-z0)/d.z;
  float t=min(tx,min(ty,tz));
  float mip=clamp(log2(max(.5,footprint*122.*(1.+.15*t)/max(.28,d.z))),0.,4.5);
  vec3 p=o+d*t;
  bool sides=tx==t;
  bool table=false;
  bool endCap=false;
  // Test a pair of shorter units, leaving the entrance aisle open.
  bool laundry=kind==5.;
  if(run>2.4) {
    float lower=laundry?.84:warm?1.03:kind==8.?1.17:1.37;
    float front=laundry?1.31:warm?2.06:1.59+.64*decor;
    float aisle=warm?1.02:1.14;
    float back=front+.57;
    for(int i=0;i<2;i++){
      // Folding bench on one side only.
      if(laundry && i==int(step(.5,decor))) continue;
      float hi=laundry?min(width-.2,aisle+1.44):width;
      vec2 interval=i==1?vec2(aisle,hi):vec2(-hi,-aisle);
      vec2 xhit=(interval-o.x)*inv.x;
      float a=max(min(xhit.x,xhit.y),(front-z0)/d.z);
      float b=min(max(xhit.x,xhit.y),(back-z0)/d.z);
      float cap=(lower-o.y)*inv.y;
      if(d.y<0.)a=max(a,cap);
      else b=min(b,cap);
      if(b>a&&a<t){
        if(d.y<0.&&a==cap)
          return (warm?vec3(.35,.206,.107):vec3(.58,.569,.53))*(.75+.24*decor);
        endCap=a==min(xhit.x,xhit.y);
        table=true;
        t=a;
        p=o+t*d;
      }
    }
  }
  vec3 led=warm?vec3(1.,.735,.465):vec3(.94,.987,1.);
  float soft=clamp(footprint*.62,.008,.4);
  if(!table && t==ty){
    float edge=min(width-abs(p.x),deep-p.z);
    float ao=.55+.45*smoothstep(0.,.64,edge);
    if(d.y>0.)return led*(.25*ao+2.7*ceilingStrip(p.xz,soft));
    vec2 grid=abs(fract(p.xz*1.67)-.5);
    float joint=smoothstep(.48-soft,.5+soft,max(grid.x,grid.y));
    vec2 image=p.xz+d.xz*high/max(.12,-d.y);
    float shine=ceilingStrip(image,.28)*(1.-smoothstep(deep-1.,deep,image.y));
    float shade=smoothstep(.14,.85,p.z);
    return led*(.41-.077*joint+shine*.15)*ao*(.68+.32*shade);
  }
  if(endCap)return led*(warm?vec3(.22,.14,.085):vec3(.255,.273,.273));
  float u=(!table&&sides?p.z:p.x+run)+decor;
  float section=floor(u*.5);
  float pick=mod(section+(table?1.:0.)+(sides?2.:0.),3.);
  float cell=kind==1. ? min(pick,1.) : kind==2. ? pick :
             kind==3. ? 3. : kind==4. ? 4. : kind==5. ? 5. :
             kind==7. ? 7. : kind==8. ? 2. : 6.;
  float y=table?p.y/(warm?1.86:2.):p.y/2.18;
  float phase=fract(u*.5);
  float skew=fract(section*.617+decor+(table?.3:.68));
  if(!warm&&skew>.6)phase=1.-phase;
  if(!warm&&kind!=5.)y*=.915+.167*skew;
  if(table&&laundry) {
    vec3 face=mix(vec3(.222,.276,.283),vec3(.628,.575,.495),step(.77,p.y));
    return face*(.53+.47*smoothstep(.05,.24,p.y));
  }
  if(table&&warm){
    float strip=1.-smoothstep(.0,.12+soft,abs(fract(p.x*10.)-.5));
    return vec3(.208,.108,.063)*(.92-.29*strip+.115*skew)*(.65+.35*smoothstep(.03,.18,p.y));
  }
  vec3 rgb=showStock(vec2(phase,y),cell,mip);
  if(laundry) {
    // Leave floor space at the ends of each bank. A second row of
    // doors is reserved for one bank of stacked machines.
    bool stacked=!sides && abs(p.x)<min(2.,width-.49);
    if(!stacked){
      float open=smoothstep(.484,.51,y);
      vec3 plaster=mix(vec3(.56,.627,.623),vec3(.088,.263,.316),
                     1.-smoothstep(.06,.073+soft,abs(y-.766)));
      rgb=mix(rgb,plaster,open);
    }
    float a=sides?min(p.z,deep-p.z):width-abs(p.x);
    float stop=sides?1.12:.71;
    float border=smoothstep(stop-soft,stop+soft,a);
    vec3 panel=mix(vec3(.358,.435,.426),vec3(.594),step(.08,y));
    rgb=mix(panel,rgb,border);
  }
  float ao=smoothstep(0.,.22,p.y);
  float fill=(.77+.23*cos(2.*u+.6*section))*(.74+.33*skew);
  float nearSide=table?1.:.7+.3*smoothstep(0.,.85,sides?deep-p.z:width-abs(p.x));
  float sideLight=table?1.14:sides?.54:.86;
  rgb=mix(rgb,vec3(.33),smoothstep(.995,1.03,y));
  return rgb*led*sideLight*fill*nearSide*(.6+.4*ao);
}
`;
