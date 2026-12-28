import { acrossShader } from "./roads/sections.ts";
import { roadSpan } from "./street-profile";
import { reflections } from "./skyline";
import * as T from "three";
import { streetImage } from "./drive-assets";
import { groundContact } from "./daylight";
import { wet } from "./light";

export function roadMaterial(
  redraw: () => void,
  walking: boolean,
  origin: T.Vector3,
) {
  const ground = (name: string, col: string, linear = false) => {
    const t = streetImage("kokusai/" + name + ".webp", col, redraw, !linear);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    return t;
  };
  const stone = ground("concrete_pavementDiffuse", "#bbbbba");
  const slabs = ground("concrete_pavementnor_gl", "#8080ff", true);
  const pores = ground("concrete_pavementarm", "#ffe300", true);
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
  const vary =
    "varying vec4 profile;varying vec2 opening;varying float station;varying vec4 basis;flat varying vec4 sweep;varying float laneWidth,track,crossing,crossDirection;\n";
  m.onBeforeCompile = (s) => {
    reflections(s, redraw);
    Object.assign(s.uniforms, {
      wet,
      phase: {
        value: new T.Vector2(
          T.MathUtils.euclideanModulo(origin.x * 6.37, 1),
          T.MathUtils.euclideanModulo(origin.z * 2.35, 1),
        ),
      },
      stone: { value: stone },
      slabs: { value: slabs },
      pores: { value: pores },
      overhead,
      guide,
      walking: { value: walking },
    });
    s.vertexShader =
      vary +
      "attribute vec2 crossAxis;attribute vec4 sweepChange;attribute vec4 streetInfo;attribute float offsetM,roadWidth,crossingM;attribute vec2 junction;\n" +
      s.vertexShader.replace(
        "#include <uv_vertex>",
        `
 #include <uv_vertex>
 profile=streetInfo;profile.z=streetInfo.z>1.5?-1.:streetInfo.z;vec2 pathUV=vec2((uv.x-.5)*${roadSpan.toFixed(1)},uv.y);opening=junction;track=offsetM;laneWidth=roadWidth;crossing=abs(crossingM);crossDirection=-sign(crossingM);
 station=uv.y;basis=vec4(crossAxis,crossAxis*pathUV.x);sweep=sweepChange;
 vMapUv=pathUV/6.35;vNormalMapUv=vMapUv;vRoughnessMapUv=vMapUv;vAoMapUv=vMapUv;
 `,
      );
    s.fragmentShader =
      vary +
      acrossShader +
      "uniform vec2 phase;uniform float guide,overhead,wet;uniform bool walking;uniform sampler2D stone,slabs,pores;\n" +
      s.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
 vec2 pathUV=sweepUV(basis,sweep,station);
 vec2 asphaltUV=pathUV/6.35;
 float x=abs(pathUV.x),edge=laneWidth*.5,along=pathUV.y;
 bool foot=laneWidth<2.6;
 float side=x-edge;
 bool softRoad=profile.w>.5;
 bool shoulderOnly=profile.z>.5||softRoad;
 float lip=foot?.16:shoulderOnly?(walking?1.29:.64):laneWidth<4.5&&!walking&&profile.z>-.5?.45:1.95;
 if(side>lip)discard;
 float mouth=pathUV.x<0.?opening.x:opening.y;
 // Let the kerb roll away from the road as it meets the intersecting street.
 float bend=smoothstep(.015,.76,mouth);
 float across=side;
 if(!foot)side-=bend*bend*1.27;
 bool entry=mouth>.69;
 float edgeBlend=smoothstep(.14,.7,mouth);
 bool paving=foot||(!entry&&side>=0.);
 vec2 slabUV=pathUV/3.3;
 vec2 p=asphaltUV+phase;
 p.x+=.28*sin(p.y*.74)+.17*cos(p.y*.6);
 vec3 road=texture2D(map,p).rgb;
 vec3 patina=texture2D(map,asphaltUV.yx*1.67+phase).rgb;
 float repairs=smoothstep(-.7,.76,sin(p.y*1.42)+.43*cos(p.x*17.));
 vec3 patches=texture2D(map,asphaltUV*.31+vec2(.4,.7)).rgb;
 float tone=clamp(.86+1.5*(patches.r-.12),.74,1.17);
 road=mix(road,patina,.14+.44*repairs)*vec3(.96,1.04,1.12)*tone;
 float lanes=floor(profile.x+.5);
 bool oneWay=profile.y>.5;
 float n=(lanes>.5?min(lanes,4.):(oneWay&&laneWidth<5.?1.:2.));
 float laneSpace=laneWidth/n;
 float fromLaneCentre=abs(mod(pathUV.x+edge,laneSpace)-laneSpace*.5);
 float wheelPath=abs(fromLaneCentre-.72);
 road*=.78+.22*smoothstep(.04,.5,wheelPath);
 float scuff=clamp(.64+patina.r*1.85+.24*(tone-.9),.59,1.);
 road*=1.-.26*(1.-smoothstep(0.,.47,abs(side)))*scuff;
 vec3 roadBase=road;
 vec3 paint=vec3(.78,.76,.69)*scuff;
 float aa=clamp(fwidth(pathUV.x),.005,.18);
 if(!softRoad&&mouth<.12&&(laneWidth>4.4||(oneWay&&laneWidth>3.94)))road=mix(road,paint,1.-smoothstep(.05,.057+aa,abs(side+.33)));
 // Keep single lanes clear. White broken lines separate traffic on
 // divided roads. The paint and the use of an odd centre lane are inferred.
 if(!entry&&!softRoad&&laneWidth>4.4&&n>1.5&&side<-.5){
   float stripe=abs(fromLaneCentre-laneSpace*.5);
   float center=(!oneWay&&mod(n,2.)<.5&&x<laneSpace*.46)?1.:0.;
   float amber=center*step(7.4,laneWidth);
   float alongAA=min(.55,fwidth(along));
   float dash=1.-smoothstep(1.92,2.02+alongAA,abs(mod(along+2.,8.)-4.));
   float pigment=max(amber,dash)*(1.-smoothstep(.052,.062+aa,stripe));
   road=mix(road,mix(paint,vec3(.91,.42,.072)*scuff,amber),pigment);
 }
 if(softRoad)road=mix(road,vec3(.37,.295,.215)*tone*(.7+patina.r),.61);
 if(!entry&&side>-.2) road*=.48+.52*smoothstep(0.,.2,-side);
 // Rounded kerb ends and a narrow precast drain return around side streets.
 float joint=min(fract(along/1.02),1.-fract(along/1.02));
 float jointShade=.64+.36*smoothstep(.001,.01+aa*.36,joint);
 if(!foot&&!entry&&side<0.&&side>-.245){
    vec3 channel=vec3(.27,.27,.25)*tone*jointShade*scuff;
    channel*=.41+.59*smoothstep(.01,.09,abs(side));
    float slot=abs(mod(along,12.)-6.);
    if(slot<.28 && abs(side+.123)<.10){
      float slit=abs(fract(along*24.)-.5);
      channel=mix(vec3(.016,.024,.029),channel*.69,smoothstep(.18,.34,slit));
    }
    road=mix(road,channel,smoothstep(-.245,-.228,side));
 }
 if(paving){
   road=texture2D(stone,pathUV/3.3).rgb*vec3(1.12,1.2,1.3);
   if(!foot){
    if(shoulderOnly)road=mix(roadBase*.73,road*vec3(.59,.53,.39),.45*scuff);
    else if(side<.17)road=paint*jointShade*.59*tone;
    else if(side>1.62)road*=1.-.27*smoothstep(1.62,1.95,side);
    else if(laneWidth>=5.&&mouth<.15&&abs(side-.72)<.12)road*=vec3(1.74,1.12,.32);
    road*=.68+.32*smoothstep(.16,.39,side);
   }
 }
 // Worn paint follows slope, road width, wetness and shadows. Unlike
 // white boxes above the deck the stripes never float over a gradient.
 if(!softRoad&&laneWidth>=4.5 && abs(crossing)<5.){
   float dz=clamp(fwidth(pathUV.y),.004,.26);
   float marks=1.-smoothstep(.214,.233+aa,abs(mod(pathUV.x+.45,.90)-.45));
   marks*=1.-smoothstep(1.52,1.55+dz,abs(crossing));
   float stop=1.-smoothstep(.154,.174+dz,abs(crossing-3.25));
   if(oneWay?crossDirection>.0:pathUV.x*crossDirection>.06) marks=max(marks,stop);
   marks*=1.-smoothstep(-.38,-.18,across);
   paint*=.78+.22*smoothstep(.035,.145,patches.r);
   road=mix(road,paint,marks);
   if(paving&&abs(crossing)<1.42&&across>.22&&across<.62){
     float dotGap=length(fract(pathUV*15.)-.5);
     road=vec3(.56,.346,.045)*(.58+.42*smoothstep(.08,.27,dotGap));
   }
 }

 float feather=smoothstep(lip-(foot?.085:.16),lip,across);
 diffuseColor.a*=1.-feather;
 diffuseColor.rgb=mix(road,roadBase,edgeBlend*smoothstep(-.48,.1,across)*.58);
 `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
 #include <roughnessmap_fragment>
 vec3 stoneARM=texture2D(pores,slabUV).rgb;
 if(paving){roughnessFactor=stoneARM.g;diffuseColor.rgb*=stoneARM.r;}
 roughnessFactor=mix(max(.46,roughnessFactor),.23+.1*repairs+.06*tone,wet);
 diffuseColor.rgb*=1.-.38*wet;
 `,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
          vec3 grain=texture2D(normalMap,p).xyz*2.-1.;
          vec3 slabN=texture2D(slabs,slabUV).xyz*2.-1.;
          vec3 surfaceN=paving?slabN:grain;
          surfaceN.xy*=normalScale*(1.-.56*wet);
          if(!entry&&!foot)surfaceN.x+=sign(pathUV.x)*(.3*exp(-abs(side-.17)*66.)-.7*exp(-abs(side)*48.));
          normal=normalize(tbn*surfaceN);
        `,
        )
        .replace(
          "#include <opaque_fragment>",
          `
 if(wet>.01&&!paving&&length(vViewPosition)<.94){
    vec3 ray=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
    vec3 mirror=cityReflection(vViewPosition,ray,vec3(.217,.289,.347));
    float incidence=1.-max(dot(normalize(vViewPosition),normal),0.);
    outgoingLight=mix(outgoingLight,mirror,.39*wet*incidence*incidence*(.25+.75*repairs));
 }
 float dist=abs(pathUV.x-track);
 float arrow=fract(along/7.+dist*.165);
 float width=mix(.085,.59,overhead);
 float route=1.-smoothstep(width,width+aa,dist);
 outgoingLight=mix(outgoingLight,vec3(.015,.237,.98),guide*route*.90);
 if(dist<mix(.39,1.1,overhead)&&arrow<.047)outgoingLight=mix(outgoingLight,vec3(.96),guide);
 #include <opaque_fragment>
 `,
        );
    groundContact(s);
  };
  return { m, overhead, guide };
}
