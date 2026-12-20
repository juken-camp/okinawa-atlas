import * as T from "three";
import { streetImage } from "./drive-assets";
import { wet } from "./light";

export function roadMaterial(redraw: () => void, walking: boolean) {
  const ground = (name: string, col: string, linear = false) => {
    const t = streetImage("kokusai/" + name + ".webp", col, redraw, !linear);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    return t;
  };
  const stone = ground("concrete_pavementDiffuse", "#bbbbba");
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
  const vary = "varying vec2 pathUV,opening;varying float laneWidth,track;\n";
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      wet,
      stone: { value: stone },
      overhead,
      guide,
      walking: { value: walking },
    });
    s.vertexShader =
      vary +
      "attribute float offsetM,roadWidth;attribute vec2 junction;\n" +
      s.vertexShader.replace(
        "#include <uv_vertex>",
        `
 #include <uv_vertex>
 pathUV=vec2((uv.x-.5)*13.6,uv.y);opening=junction;track=offsetM;laneWidth=roadWidth;
 vMapUv=pathUV/6.35;vNormalMapUv=vMapUv;vRoughnessMapUv=vMapUv;vAoMapUv=vMapUv;
 `,
      );
    s.fragmentShader =
      vary +
      "uniform float guide,overhead,wet;uniform bool walking;uniform sampler2D stone;\n" +
      s.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
 float x=abs(pathUV.x),edge=laneWidth*.5,along=pathUV.y;
 bool foot=laneWidth<2.6;
 float side=x-edge;
 if(side>(foot?.16:laneWidth<4.5&&!walking?.45:1.95))discard;
 bool entry=(pathUV.x<0.?opening.x:opening.y)>.44;
 vec2 p=vMapUv;
 p.x+=.28*sin(p.y*.74)+.17*cos(p.y*.6);
 vec3 road=texture2D(map,p).rgb;
 vec3 patina=texture2D(map,vMapUv.yx*1.67).rgb;
 float repairs=smoothstep(-.7,.76,sin(p.y*1.42)+.43*cos(p.x*17.));
 road=mix(road,patina,.12+.5*repairs)*vec3(1.16,1.27,1.39);
 float wheelPath=abs(abs(x-edge*.5)-.72);
 road*=.85+.15*smoothstep(.02,.4,wheelPath);
 vec3 paint=vec3(.78,.76,.69)*clamp(.68+patina.r*1.7,.43,1.);
 float aa=clamp(fwidth(pathUV.x),.005,.18);
 if(!entry&&laneWidth>4.4)road=mix(road,paint,1.-smoothstep(.05,.057+aa,abs(side+.33)));
 if(!entry&&laneWidth>5.1&&(laneWidth>=7.4||mod(along,8.)<4.)){
  vec3 center=laneWidth>=7.4?vec3(1.,.39,.039):paint;
  road=mix(road,center,1.-smoothstep(.055,.058+aa,x));
 }
 if(!entry&&side>-.2) road*=.48+.52*smoothstep(0.,.2,-side);
 if(foot||(!entry&&side>=0.)){
   road=texture2D(stone,pathUV/3.3).rgb*vec3(1.12,1.2,1.3);
   if(!foot){
    if(side<.17)road=paint*.65;
    else if(laneWidth>=5.&&abs(side-.72)<.12)road*=vec3(1.74,1.12,.32);
    road*=.68+.32*smoothstep(.16,.39,side);
   }
 }
 diffuseColor.rgb=road;
 `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
 #include <roughnessmap_fragment>
 roughnessFactor=mix(roughnessFactor,.19+.07*repairs,wet);
 diffuseColor.rgb*=1.-.38*wet;
 `,
        )
        .replace(
          "#include <opaque_fragment>",
          `
 float dist=abs(pathUV.x-track);
 float arrow=fract(along/7.+dist*.165);
 float width=mix(.085,.59,overhead);
 float route=1.-smoothstep(width,width+aa,dist);
 outgoingLight=mix(outgoingLight,vec3(.015,.237,.98),guide*route*.90);
 if(dist<mix(.39,1.1,overhead)&&arrow<.047)outgoingLight=mix(outgoingLight,vec3(.96),guide);
 #include <opaque_fragment>
 `,
        );
  };
  return { m, overhead, guide };
}
