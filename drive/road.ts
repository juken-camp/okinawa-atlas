import {
  asphalt as grainFinish,
  asphaltResponse,
  asphaltVertex,
  asphaltFrame,
  asphaltReflection,
  wheelWear,
  occlusion,
} from "./roads/asphalt.ts";
import { acrossShader } from "./roads/sections.ts";
import { concrete, concreteSamplers } from "./roads/concrete.ts";
import { soilTextures } from "./materials";
import { paintShader } from "./roads/paint.ts";
import { roadSpan } from "./street-profile";
import { reflections } from "./skyline";
import * as T from "three";
import { streetTile, pavingTiles, pavingStones } from "./roads/walk-finish.ts";
import { groundContact } from "./daylight";
import { wet } from "./light";

export function roadMaterial(
  redraw: () => void,
  walking: boolean,
  _origin: T.Vector3,
) {
  const ground = streetTile(redraw);
  const tiles = pavingTiles(redraw);
  const m = new T.MeshStandardMaterial({
    map: ground("asphalt_02Diffuse", "#75797b"),
    normalMap: ground("asphalt_02nor_gl", "#8080ff", true),
    normalScale: new T.Vector2(0.56, 0.56),
    roughnessMap: ground("asphalt_02arm", "#ffe300", true),
    aoMap: ground("asphalt_02arm", "#ffe300", true),
    transparent: true,
    depthWrite: true,
    side: T.DoubleSide,
    forceSinglePass: true,
  });
  const overhead = { value: 0 },
    guide = { value: 1 };
  m.userData.overhead = overhead;
  const vary = `
 flat varying vec4 profile, finish, mark;
 varying vec2 opening,lips;
 varying float station,laneWidth,track,lineInset;
 varying vec4 basis;
 flat varying vec4 sweep, grad, stripes;
`;
  const paintScale = { value: 1 },
    blockOrigin = asphaltFrame(m, paintScale);
  m.onBeforeCompile = (s) => {
    reflections(s, redraw);
    Object.assign(s.uniforms, soilTextures(redraw), {
      wet,
      blockOrigin,
      paintScale,
      ...tiles,
      overhead,
      guide,
      walking: { value: walking },
    });
    s.vertexShader =
      vary +
      "uniform bool walking;uniform vec2 blockOrigin;attribute vec2 crossAxis,cover;attribute vec4 vergeM;attribute vec4 sweepChange,paving,markM,stationChange,crossPaint;attribute vec4 streetInfo;attribute float offsetM,roadWidth,crossingM;attribute vec2 junction;\n" +
      s.vertexShader.replace(
        "#include <uv_vertex>",
        `
 #include <uv_vertex>
 profile=streetInfo;
 profile.z=markM.z;
 finish=paving;
 finish.z=mod(paving.z,4.);
 lineInset=.34*(1.-floor(mod(paving.z,64.)/4.)/9.);
 mark=vec4(markM.xy,markM.z>0.?uv.y-crossingM:-1000.,markM.w);
 vec2 pathUV=vec2((uv.x-.5)*${roadSpan.toFixed(1)},uv.y);
 opening=junction;track=offsetM;laneWidth=roadWidth;lips=vergeM.xy;
 station=uv.y;basis=vec4(crossAxis,crossAxis*pathUV.x);sweep=sweepChange;grad=stationChange;
 // The two shoulder materials and the lane paint class belong to
 // vehicles. On matched footways reuse these flat components instead
 // of occupying another varying. Negative z marks a path station.
 if(walking&&vergeM.z!=0.&&roadWidth<2.6)finish.xyz=vec3(vergeM.zw,-1.-uv.y);
 stripes=crossPaint;
 vMapUv=position.xz;${asphaltVertex}vAoMapUv=cover.x>0.?cover:vec2(0.,-cover.y);
 // Roughness shares the asphalt UV. Carry continuous shoulder widths
 // here without another pair of varyings on mobile. The surface class
 // itself is a flat attribute and must not be interpolated.
 // Ground shoulders follow the same kerb without acquiring bridge paint.
 vRoughnessMapUv=floor(paving.xy*.125)*(paving.z>=64.?-.25:.25);
 if(!walking&&vergeM.z>0.){
   float edgeM=mod(vergeM.z,2048.)*.001;
   track+=.4*edgeM*edgeM*edgeM;
   vRoughnessMapUv.y=min(vRoughnessMapUv.y,-edgeM);
   // Reserve the second flat component for the channel slope.
   finish.x=-1.-mod(paving.x,8.)-8.*mod(paving.y,8.);
   finish.y=(floor(vergeM.z/2048.)-2048.)/1024.;
   if(markM.x<=-2048.){
     // Six low bits carry the two materials. A further pair of
     // bytes encodes the guide at the ends of the swept interval.
     finish.x-=64.*(-2048.-markM.x);
     if(markM.y<=-2048.)finish.z+=4.*(-2048.-markM.y);
     mark.xy=vec2(uv.y,float(gl_VertexID/2)/max(.01,uv.y));
   }
 }else if(!walking&&vergeM.z<0.&&paving.w<64.){
   // A plain, unmarked car strip has no side materials or paint.
   // Its two triangles end on the same indexed station pair.
   finish.xyz=vec3(-vergeM.z/2048.,uv.y,float(gl_VertexID/2)/max(.01,uv.y));
 }
 `,
      );
    s.fragmentShader =
      vary +
      pavingStones +
      acrossShader +
      paintShader +
      concreteSamplers(s.uniforms) +
      "uniform float guide,overhead,wet,paintScale;uniform bool walking;uniform sampler2D stone,slabs,pores;\n" +
      s.fragmentShader
        // Reuse the spare UV pair rather than exceed the interpolator
        // budget on a mobile GPU. The ARM map follows the normal map.
        .replace("#include <aomap_fragment>", occlusion)
        .replace(
          "#include <map_fragment>",
          `
 vec2 pathUV=sweepUV(basis,sweep,station);

 // Recover the same fraction for the guide, the pavement and its lips.
 // Otherwise a varying offset falls on the triangle diagonal, especially
 // on the inner edge of a bend where the side is shorter than the centre.
 vec4 sizeM=vec4(track,laneWidth,lips)+grad*(pathUV.y-station);
 float x=abs(pathUV.x),edge=sizeM.y*.5,along=pathUV.y;
 bool foot=sizeM.y<2.6;
 float side=x-edge;
 // Keep the navigation guide, stop lines and zebra distances in the
 // route frame. Only the repeated lane pattern follows the mapped stroke.
 vec4 controls=mark;
 float codeM=floor((mark.w+16.)/32.);
 controls.w-=32.*codeM;
 float stripeM=along*paintScale+codeM/1024.;
 bool softRoad=profile.w>.5;
 float lip=pathUV.x<0.?sizeM.z:sizeM.w;
 float specification=finish.z,midFade=.5,asphaltEdge=-1.;
 float surface=pathUV.x<0.?finish.x:finish.y;
 float shoulder=pathUV.x<0.?vRoughnessMapUv.x:vRoughnessMapUv.y;
 if(!walking&&finish.x<0.){
   float materials=-1.-finish.x;
   surface=pathUV.x<0.?materials:floor(materials*.125);
   if(pathUV.x>=0.)shoulder+=finish.y*(pathUV.y-station);
   if(materials>=64.){
     float pair=floor(materials/64.);
     vec2 change=vec2(floor(pair/256.),mod(pair,256.))-128.;
     float t=clamp(1.+(along-mark.x)*mark.y,0.,1.);
     vec2 f=vec2(1.-t,t);
     f*=f;
     sizeM.x+=dot(change,f*f)/512.;
     if(finish.z>=4.){
       // The low two bits still select the original lane paint.
       specification=mod(finish.z,4.);
       if(pathUV.x>=0.){
         float ends=mod(floor(finish.z*.25),65536.);
         float tones=floor(finish.z/262144.);
         if(tones>0.)asphaltEdge=mix(floor(tones/8.),mod(tones,8.),t)/7.;
         vec2 h=vec2(floor(ends/256.),mod(ends,256.))-128.;
         shoulder-=mix(h.x,h.y,t)*t*(1.-t)/128.;
       }
     }
     controls.xy=vec2(-1000.);
   }
 }
 if(!walking&&finish.x>255.){
   surface=0.;
   specification=0.;
   vec2 knots=vec2(floor(finish.x/4096.),mod(finish.x,4096.));
   float t=clamp(1.+(along-finish.y)*finish.z,0.,1.);
   vec2 f=vec2(1.-t,t),sq=f*f,w=sq*sq;
   sizeM.x+=dot(w,vec2(8.)-floor(knots/256.))/32.;
   // Only redistribute opacity *inside* the existing 16 cm feather.
   // The opaque strip and the clipping boundary do not move.
   vec2 slope=vec2(8.)-mod(floor(knots/(pathUV.x<0.?1.:16.)),16.);
   midFade+=dot(w*w*w*sq,slope)/(112.*.16);
 }
 surface=mod(surface,8.);
 bool deckSpan=shoulder>.0;
 shoulder=abs(shoulder);
 bool shoulderOnly=surface<.5;
 vec2 pixel=clamp(fwidth(pathUV),vec2(.002),vec2(6.));
 float code=mod(profile.z,4.);
 float approach=profile.z<16.?0.:(profile.z<32.?1.:-1.);
 vec3 zebraUV=crossingUV(stripes,vMapUv);
 vec2 zebraPixel=clamp(fwidth(zebraUV.xy),vec2(.002),vec2(6.));
 float face=dot(stripes.zw,vec2(-basis.y,basis.x))>=0.?1.:-1.;
 float crossing=code>=2.?face*zebraUV.y:along-mark.z;
 float arrow=chevron(along,pathUV.x-sizeM.x,overhead);
 if(side>lip)discard;
 float mouth=pathUV.x<0.?opening.x:opening.y;
 // Let the kerb roll away from the road as it meets the intersecting street.
 float bend=smoothstep(.015,.76,mouth);
 float across=side;
 if(!foot)side-=bend*bend*1.27+shoulder;
 bool entry=mouth>.69;
 float edgeBlend=smoothstep(.14,.7,mouth);
 bool bed=foot&&finish.z<0.;
 // A crossing in the walking graph can include both approach slabs.
 // End the blacktop at the marked road edge, never at a route sample.
 bool returnSlab=bed&&code>=2.&&zebraUV.z>=1.&&abs(zebraUV.x)>zebraUV.z;
 bool crossingPath=finish.w==4.&&!returnSlab;
 bool paving=(foot&&!crossingPath)||(!foot&&!entry&&side>=0.&&!shoulderOnly);
 bool onPath=bed&&paving;
 vec2 slabUV=pathUV/1.8;
 if(onPath)slabUV=vec2(sign(finish.x)*pathUV.x,abs(finish.x)-1.+(along+finish.z+1.)*finish.y)/1.8;
 ${grainFinish}
 float lanes=floor(profile.x+.5);
 bool oneWay=profile.y>.5;
 float n=(lanes>.5?min(lanes,4.):(oneWay&&sizeM.y<5.?1.:2.));
 float lateral=pathUV.x;
 bool castRoad=mod(finish.w,64.)==1.&&!paving&&!softRoad;
 ${concrete}
 ${wheelWear}
 road*=1.-.26*(1.-smoothstep(0.,.47,abs(side)))*scuff*(1.-edgeBlend);
 vec3 roadBase=road;
 vec3 paint=vec3(.78,.76,.69)*scuff;
 float aa=clamp(fwidth(pathUV.x),.005,.18);
 if(!foot&&!softRoad){
   float open=max(opening.x,opening.y);
   float strength=1.-smoothstep(.04,.53,open);
   strength*=smoothstep(1.7,2.46,approach==0.?abs(crossing):-approach*crossing);
   vec2 paintPixel=vec2(pixel.x,pixel.y*paintScale);
   float line=lines(pathUV.x,stripeM,edge,lanes,controls.w,specification,lineInset,paintPixel);
   if(deckSpan&&lanes==2.&&specification!=1.){
     line=max(ink(abs(pathUV.x)-edge+lineInset,.075,pixel.x),ink(pathUV.x,.065,pixel.x)*dash(stripeM,paintPixel.y));
   }
   road=mix(road,paint,line*strength);
 }
 if(softRoad)road=mix(road,vec3(.37,.295,.215)*tone*(.7+patina.r),.61);
 if(!foot&&!entry&&!shoulderOnly&&side>-.2)road*=.52+.48*smoothstep(0.,.2,-side);
 if(!foot&&!entry&&shoulderOnly&&side>0.)road=roadBase*mix(.88,.61,smoothstep(0.,lip,side));
 if(deckSpan&&across>.08) road*=.98-.36*smoothstep(lip-.34,lip,across);
 // Rounded kerb ends and a narrow precast drain return around side streets.
 float joint=abs(fract(along/.6+.5)-.5)*.6;
 float jointShade=1.-.36*band(joint,.006,pixel.y);
 float grate=0.,barLight=0.,gutter=0.;
 if(!foot&&!entry&&!softRoad&&!shoulderOnly&&side<0.&&side>-.34){
    // 30 cm concrete channel. Wet fines collect at the inner lip;
    // steel intake, frame and slits share the same metre coordinates.
    float u=side+.151;
    gutter=band(u,.148,pixel.x)*(1.-smoothstep(.18,.68,mouth));
    vec3 channel=vec3(.225,.219,.199)*tone*(.51+.49*jointShade)*scuff;
    channel*=.52+.48*smoothstep(.012,.108,-side);
    channel*=1.-.32*band(u+.134,.007,pixel.x);
    float v=mod(along,12.)-6.;
    float rim=band(v,.279,pixel.y)*band(u,.127,pixel.x);
    if(rim>0.){
      float inside=band(v,.243,pixel.y)*band(u,.106,pixel.x);
      float slit=bars(v,.043,.0125,pixel.y)*(1.-band(u,.008,pixel.x));
      vec3 metal=vec3(.111,.124,.135)*tone;
      barLight=bars(v+.0135,.043,.0028,pixel.y);
      metal*=.81+.46*barLight;
      vec3 voids=mix(metal,vec3(.012,.016,.015),slit*.95);
      float border=band(v,.265,pixel.y)*band(u,.117,pixel.x);
      vec3 inlet=mix(vec3(.034),mix(metal*1.2,voids,inside),border);
      channel=mix(channel,inlet,rim);
      grate=gutter*rim*(1.-inside*slit);
    }
    road=mix(road,channel,gutter);
 }
 vec4 paver=vec4(0.);
 bool blocks=paving&&!foot&&surface==5.&&side>=.17;
 if(paving){
   road=texture2D(stone,slabUV).rgb*vec3(1.12,1.18,1.21);
   if(!foot&&side>=0.){
     if(blocks){
        paver=paverFinish(vec2(x,stripeM),pixel);
        road=mix(vec3(.329,.284,.228),road,.11)*paver.x;
     }
     if(asphaltEdge>=0.)road=mix(road,roadBase*1.18,asphaltEdge);
     else if(surface==4.)road=roadBase*1.18;
     if(side<.17)road=paint*jointShade*.59*tone;
     road*=.73+.27*smoothstep(.16,.39,side);
     road*=1.-.2*smoothstep(lip-.28,lip,across);
   }
 }
 if(!softRoad&&(!foot||code>=2.)){
   float marks=foot?0.:stopLine(along,pathUV.x,edge,lanes,controls,crossing,code,approach,pixel);
   marks*=1.-smoothstep(-.38,-.18,across);
   if(abs(crossing)<5. && code>=2.){
     marks=max(marks,crossBars(zebraUV,zebraPixel));
     if(paving&&mod(profile.z,16.)>=8.&&abs(crossing)<1.45&&across>.22&&across<.62){
       float dotGap=length(fract(pathUV*15.)-.5);
       road=vec3(.56,.346,.045)*(.58+.42*smoothstep(.08,.27,dotGap));
     }
   }
   road=mix(road,paint,marks*(.78+.22*smoothstep(.035,.145,patches.r)));
 }
 float feather=smoothstep(lip-(foot?.085:.16),lip,across);
 if(midFade!=.5&&across>lip-.16){
   float t=clamp(1.+(across-lip)/.16,0.,1.);
   float v=t*(1.-midFade);
   feather=smoothstep(0.,1.,v/(v+(1.-t)*midFade));
 }
 diffuseColor.a*=1.-feather;
 diffuseColor.rgb=mix(road,roadBase,edgeBlend*smoothstep(-.48,.1,across)*.58);
 `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
 float roadWet=wet*(1.-vAoMapUv.x*(1.-vAoMapUv.y*.71));
 float edgeFraction=x/max(.1,edge);
 ${asphaltResponse}
 if(paving){
   vec3 stoneARM=texture2D(pores,slabUV).rgb;
   roughnessFactor=mix(blocks?paver.y:stoneARM.g,.52,roadWet);
   coverAO=blocks?mix(1.,stoneARM.r,.15):stoneARM.r;
 }
 roughnessFactor=mix(roughnessFactor,.46-.18*roadWet,grate);
 `,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          `
 #include <metalnessmap_fragment>
 metalnessFactor=mix(metalnessFactor,.54,grate);
 `,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
          vec2 rightAxis=normalize(basis.xy);
          vec3 surfaceN=grain;
          if(paving){
            surfaceN=texture2D(slabs,slabUV).xyz*2.-1.;
            if(blocks)surfaceN=vec3(surfaceN.xy*.14+paver.zw*vec2(sign(pathUV.x),1.),1.);
            if(onPath)surfaceN.xy*=sign(finish.xy);
            surfaceN.xy=mat2(rightAxis,vec2(-rightAxis.y,rightAxis.x))*surfaceN.xy;
          }
          surfaceN.xy*=normalScale*(1.-.50*wetness);
          if(!entry&&!foot&&!shoulderOnly)surfaceN.xy+=rightAxis*sign(pathUV.x)*(.3*exp(-abs(side-.17)*66.)-.7*exp(-abs(side)*48.));
          // Three adjusts the derivative tangent frame of smooth
          // double-sided geometry for back faces. These normals use
          // the same world XZ basis as the flat-shaded side streets.
          surfaceN.xy*=faceDirection;
          normal=normalize(tbn*surfaceN);
        `,
        )
        .replace(
          "#include <opaque_fragment>",
          `
 ${asphaltReflection}
 // The second cover channel outside a tunnel stores the occluded sky
 // beneath a flyover. Preserve sunlight and ambient contrast on its edges.
 outgoingLight*=1.-.48*max(-vAoMapUv.y,0.)*(1.-overhead);
 if(vAoMapUv.x>0.){
    // Built-in tunnel lights are a pair every ten metres. Their pools
    // remain attached to the road when seeking or changing the weather.
    float lamp=.5+.5*cos(along*.62831853);
    float under=1.-smoothstep(1.4,3.6,abs(x-1.932));
    vec3 bulbs=vec3(.39,.328,.249)*(.42+.58*lamp)*(.65+.35*under);
    vec3 ambient=vec3(.194,.201,.25);
    vec3 shade=diffuseColor.rgb*(ambient+bulbs);
    float windowLight=.8*vAoMapUv.y;
    outgoingLight=mix(outgoingLight,mix(shade,outgoingLight,windowLight),vAoMapUv.x*(1.-overhead));
 }
 float dist=abs(pathUV.x-sizeM.x);
 float width=mix(.085,.59,overhead);
 // Extra pavement can continue along the same tag beyond a route end.
 // It never extends the active navigation guide.
 float onRoute=along>=0.&&finish.w<64.?guide:0.;
 float route=1.-smoothstep(width,width+aa,dist);
 outgoingLight=mix(outgoingLight,vec3(.015,.237,.98),onRoute*route*.90);
 outgoingLight=mix(outgoingLight,vec3(.96),onRoute*arrow);
 #include <opaque_fragment>
 `,
        );
    groundContact(s);
  };
  return { m, overhead, guide };
}
