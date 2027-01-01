import { returnMask } from "./office-return.ts";
import { bayAddress } from "./window-address.ts";
import * as T from "three";
import { streetImage } from "./drive-assets";
import { evening, night } from "./day-cycle.ts";
import { sunlight } from "./sun.ts";
import {
  frontageGrid,
  frontageCell,
  listDepth,
  tableWidth,
  tableRows,
  wallGrid,
  type MirrorWall,
} from "./reflection-grid.ts";

// Local wall intersections shared by windows, car paint, car glass and
// rain. Rebuild only with the rest of the neighbourhood. No second view,
// extra scene pass, additional maps or per-frame texture allocations.
const field = { value: null as T.DataTexture | null };
const center = { value: new T.Vector3() };
const lo = { value: new T.Vector3(1, 1, 1) };
const hi = { value: new T.Vector3() };
let grid: ReturnType<typeof wallGrid> | undefined;
type Site = { mirror: MirrorWall };
export function bakeSkyline(
  ox: number,
  oz: number,
  level: number,
  sites: Site[],
) {
  if (!grid || !field.value) {
    grid = wallGrid();
    const tex = new T.DataTexture(
      grid.data,
      tableWidth,
      tableRows,
      T.RGBAFormat,
      T.FloatType,
    );
    tex.name = "Neighbourhood wall intersections";
    field.value = tex;
  } else grid.reset();
  center.value.set(ox, Math.round(level), oz);
  for (const { mirror } of sites) grid.add(mirror, center.value.y);
  grid.measureGaps();
  lo.value.fromArray(grid.low);
  hi.value.fromArray(grid.high);
  field.value.needsUpdate = true;
  return grid.stats();
}

// Borrow the same CPU records as the windows. The grid can be repacked
// in place on a seek, and its vertical reference can change on a hill.
const soundField = {
  origin: center.value,
  get faces() {
    return grid!.faces();
  },
};
export function streetWalls() {
  return grid ? soundField : undefined;
}

export function reflections(
  s: T.WebGLProgramParametersWithUniforms,
  refresh: () => void,
) {
  Object.assign(s.uniforms, {
    skyline: field,
    skylineCenter: center,
    skylineLow: lo,
    skylineHigh: hi,
    mirrorSun: sunlight,
    mirrorNight: night,
    mirrorEvening: evening,
    reflectionWall: { value: streetImage("facades.webp", "#e6dfd1", refresh) },
  });
  s.fragmentShader =
    `
 uniform highp sampler2D skyline;
 uniform sampler2D reflectionWall;
 uniform vec3 skylineCenter,mirrorSun,skylineLow,skylineHigh;
 uniform float mirrorNight,mirrorEvening;
 vec4 readWall(int n){
    return texelFetch(skyline, ivec2(n%${tableWidth},n/${tableWidth}),0);
 }
 float wedgeXZ(vec2 u,vec2 v){ return u.x*v.y-u.y*v.x; }
 // This is the low-frequency reflected radiance. It follows the forward
 // pass's bay divisions, floors, handedness, family and evening circuits,
 // without tracing secondary rays, interior geometry or an inferred sign.
 vec3 reflectedFace(vec2 uv, float id, vec2 normalXZ,float distanceM,float angle) {
    float sunlight=max(0.,dot(mirrorSun.xz,normalXZ));
    float tilt=smoothstep(.02,.2,angle);
    float diffuse=.56+1.24*sunlight;
    if(id<0.)return vec3(.384,.399,.407)*diffuse;
    float panel=mod(id,4.);
    float bits=mod(id,512.);
    float seed=fract(floor(bits*.25)*.618034);
    float style=floor(mod(id,262144.)/512.);
    float role=mod(style,8.);
    // Blank returns, loading and service faces have no lit window grid.
    if(role>4.5){
       // Low-pass the seams and the concrete-block screens of the same
       // service elevation. A blank return never borrows a window.
       vec2 block=fract(uv*vec2(5.,1.));
       vec2 joint=min(block,1.-block);
       float sharp=tilt*(1.-smoothstep(13.,36.,distanceM));
       float mortar=.85+.15*smoothstep(.0,.033,min(joint.x,joint.y));
       vec2 bay=min(fract(uv),1.-fract(uv));
       float vent=step(.67,seed)*smoothstep(.09,.13,min(bay.x,bay.y*.82));
       float base=.51+.49*smoothstep(.0,.89,uv.y);
       return vec3(.416,.431,.421)*diffuse*base*mix(.97,mortar,sharp)*(1.-.247*vent);
    }
    float layoutId=mod(floor(id/262144.),8.);
    vec2 indexRC=floor(uv);
    vec2 st=fract(uv);
    bool gallery=id>=2097152.;
    ${bayAddress}
    float lod=clamp(1.32+log2(1.+distanceM*.095)+1.4*(1.-tilt),1.6,4.8);
    vec4 wall=textureLod(reflectionWall,coord,lod);
    vec3 paint=wall.rgb;
    bool curtain=layoutId>1.5 && abs(layoutId-5.)>.5;
    float count=curtain && abs(layoutId-4.)>.5 ? 2. : 3.;
    float bay=floor(uv.x*count);
    float windowX=fract(uv.x*count);
    float metal=min(windowX,1.-windowX);
    bool sliding=abs(layoutId-4.)<.5;
    bool ribbon=abs(layoutId-2.)<.5;
    bool frame=abs(layoutId-3.)<.5;
    float gap=sliding?.113:ribbon?.026:layoutId>5.5?.075:.006;
    float low=sliding?.22+seed*.068:ribbon?.295:layoutId>5.5?.13:.105;
    float high=frame?.929:sliding?.799:.839;
    ${returnMask}
    float blur=.017+.035*smoothstep(11.,35.,distanceM);
    float panes=smoothstep(gap-blur,gap+blur,metal)*smoothstep(low-blur,low+blur,st.y)
             *(1.-smoothstep(high-blur,high+blur,st.y));
    float openArea=curtain?panes:smoothstep(.12,.43,1.-wall.a);
    bool landing=role==0. && indexRC.y>.5 && bay+1.==floor(style/8.);
    if(curtain||landing){
      vec3 tint=vec3(.059,.125,.164)*(.55+.8*fract(bay*.17+indexRC.y*.71+seed));
      vec3 plaster=mix(vec3(.51,.49,.425),vec3(.84,.82,.764),fract(seed*6.112));
      plaster=mix(plaster,vec3(.53,.56,.57),.66*smoothstep(.7,1.,seed));
      if(frame&&!upperReturn) plaster*=mix(vec3(.39,.43,.47),vec3(.82,.83,.715),seed);
      // The same vertical stair opening as the main facade. Door
      // strips can still have rooms above the lobby.
      bool core=landing||(seed>=.32 && fract(bay*.381+seed*.57)>=.83
                        && (role==0.||indexRC.x!=floor(style/8.)));
      if(core){
        float centre=abs(windowX-.5)*(sliding?2.24:3.15);
        float vent=(1.-smoothstep(.38,.62,centre))*smoothstep(.06,.19,min(st.y,1.-st.y));
        paint=plaster*(.91-.38*vent);
        openArea=0.;
      }else paint=mix(plaster*(.85+.23*wall.r),tint,openArea);
    }
    float balcony=gallery?(.89-.18*step(.5,indexRC.y)):1.;
    float base=.41+.59*smoothstep(0.,.67,uv.y);
    float coping=1.-.21*smoothstep(.72,.99,st.y);
    paint*=diffuse*base*balcony*coping;
    if(mirrorEvening>0.){
      float bayHash=fract(seed*49.34+bay*.7638+indexRC.y*.431);
      float floorSet=fract(seed*12.791+indexRC.y*.349);
      float power=fract(3.69*bayHash+seed+.11*indexRC.y);
      float lamp=fract(sin(dot(vec2(bay,indexRC.y),vec2(23.33,8.11))+bits)*213.);
      float home=step(1.5,panel);
      float lit=smoothstep(.54,.69,.86*lamp+.14*floorSet+.11*home-.12*(1.-home)*step(.69,floorSet));
      float warm=smoothstep(.32,.78,.33*seed+.67*fract(power*7.43+bayHash*.72)+.16*home);
      vec3 bulb=mix(vec3(.85,.95,1.09),vec3(1.11,.63,.301),warm);
      float entry=step(.5,role)*step(abs(indexRC.x-floor(style/8.)),.1)*step(indexRC.y,.1);
      // Mirrors go through the same blue ambient filter as the sky.
      // Keep the warm source term separate from the shaded diffuse wall.
      vec3 radiant=mix(bulb*lit*openArea*(.18+.54*power),vec3(.68,.45,.25)*panes,entry);
      paint+=mirrorEvening*radiant*mix(vec3(1.),vec3(7.3,3.7,1.8),mirrorNight);
    }
    return paint;
 }
 vec3 traceBuildings(vec3 viewPos,vec3 dir,vec3 background,out float depthM){
   depthM=1e4;
   vec3 origin=(cameraPosition-vec3(vec4(viewPos,0.)*viewMatrix))*69.-skylineCenter;
   vec2 v=dir.xz;
   if(skylineLow.x>skylineHigh.x || dot(v,v)<.00015)return background;
   // Enter and leave the actual wall volume in ray metres. Zero
   // components are parallel to a slab, never reciprocals of zero.
   vec3 signRay=step(vec3(0.),dir)*2.-1.;
   vec3 inv=signRay/max(abs(dir),vec3(1.e-7));
   vec3 a=(skylineLow-origin)*inv;
   vec3 b=(skylineHigh-origin)*inv;
   vec3 nearT=min(a,b),farT=max(a,b);
   float enter=max(.2,max(nearT.x,max(nearT.y,nearT.z)));
   float leave=min(65.,min(farT.x,min(farT.y,farT.z)));
   if(leave<enter)return background;
   const float cell=${frontageCell};
   const int count=${frontageGrid};
   vec2 source=origin.xz/cell+float(count)*.5;
   ivec2 index=ivec2(clamp(floor(source+v*(enter/cell)),vec2(0.),vec2(float(count-1))));
   vec2 forward=step(vec2(0.),v);
   ivec2 stepCell=ivec2(forward*2.-1.);
   vec2 delta=cell/max(abs(v),vec2(1.e-6));
   vec2 edgeT=abs(vec2(index)+forward-source)*delta;
   vec4 matchFace=vec4(0.);
   vec3 direction=vec3(0.);
   // Exact ray/vertical-wall hit in metres. Select the first crossing
   // *along the ray*, not the first building in a rasterisation order.
   for (int n=0;n<28;n++){
     if(min(index.x,index.y)<0||max(index.x,index.y)>=count)break;
     vec4 refs=readWall(index.y*count+index.x);
     if(refs.x>0.){
       int slot=0;
       for(int k=0;k<${listDepth * 4};k++){
         int address=int(refs[slot]);
         if(address==0)break;
         if(address<0){refs=readWall(-address);slot=0;continue;}
         vec4 edge=readWall(address);
         vec2 d=edge.zw;
         vec2 start=edge.xy-origin.xz;
         float det=wedgeXZ(v,d);
         if(abs(det)>.00001){
           float t=wedgeXZ(start,d)/det;
           float u=wedgeXZ(start,v)/det;
           if(t>.21 && t<depthM && u>=-.00001 && u<=1.00001){
             vec4 info=readWall(address+1);
             float height=origin.y+t*dir.y-info.x;
             if(det*info.z<0. && height>=-.22 && height<info.y) {
               depthM=t;
               float scaleCode=abs(info.z);
               matchFace=vec4(clamp(u,.0,.999999)*mod(scaleCode,256.),
                 max(.0,height)*floor(scaleCode/256.)/info.y,info.w,info.y-height);
               vec2 normalXZ=sign(info.z)*normalize(vec2(d.y,-d.x));
               direction=vec3(normalXZ,-dot(v,normalXZ));
             }
           }
         }
         if(slot>=3)break;
         slot++;
       }
     }
     if(refs.x<0.){
       // The next crossing of a non-empty cell cannot be closer than
       // the far edge of this certified empty square. Advance in whole
       // grid steps so that a ray on a corner still visits both sides.
       float gap=-refs.x;
       vec2 border=edgeT+gap*delta;
       float through=min(border.x,border.y);
       if(through>=min(leave,depthM))break;
       vec2 jump=clamp(floor((vec2(through)-edgeT)/delta)+1.,vec2(0.),vec2(gap));
       if(border.x<border.y)jump.x=gap+1.;
       else jump.y=gap+1.;
       index+=ivec2(jump)*stepCell;
       edgeT+=jump*delta;
       continue;
     }
     if(min(edgeT.x,edgeT.y)>=min(leave,depthM))break;
     if(edgeT.x<edgeT.y){index.x+=stepCell.x;edgeT.x+=delta.x;}
     else {index.y+=stepCell.y;edgeT.y+=delta.y;}
   }
   if(depthM>=65.)return background;
   vec3 reflected=reflectedFace(matchFace.xy,matchFace.z,direction.xy,depthM,direction.z);
   float visibility=(1.-smoothstep(36.,65.,depthM))*smoothstep(0.,.25,matchFace.w);
   return mix(background,reflected+vec3(.015,.019,.024),visibility*.93);
 }
 vec3 cityReflection(vec3 viewPos,vec3 dir,vec3 background){
   float depthM;
   return traceBuildings(viewPos,dir,background,depthM);
 }
 ` + s.fragmentShader;
}
