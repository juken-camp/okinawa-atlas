import type { StoreKind } from "./store-survey.ts";

// Stock selection is illustrative. Do not invent a shop for an unknown
// building. Offices, banks etc. keep the original lobby treatment.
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
