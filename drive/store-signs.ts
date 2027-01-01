import * as T from "three";
import { storeKinds } from "./store-survey";
import { streetImage } from "./drive-assets";
import { storeInterior } from "./shop-interior";
import { copy } from "./storefront-plan";
import { verticalCopy, verticalCols, verticalRows } from "./projecting-sign";
import { receiveBlockLight } from "./block-light";
import { night, wet, light } from "./light";
import { skyUv } from "./sun";
import { reflectedStreet, shareGlazing } from "./reflected-street";

// A single mask shared by the whole drive. Padding avoids sampling a
// neighbouring line when lettering becomes subpixel on a phone.
const cols = 3,
  rows = Math.ceil(storeKinds.length / cols),
  w = 384,
  h = 80;
let ink: T.CanvasTexture | undefined;
function lettering() {
  if (ink) return ink;
  const c = document.createElement("canvas");
  c.width = cols * w;
  c.height = rows * h;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = "#f00";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  storeKinds.forEach((kind, i) => {
    const [title, small] = copy[kind];
    const x = w * (0.5 + (i % cols)),
      y = h * Math.floor(i / cols);
    const display = /^(meal|soba|pub|bar|flower|noodle|treat|bread)$/.test(
      kind,
    );
    const font = display
      ? '"Hiragino Mincho ProN", "Noto Serif CJK JP", serif'
      : '"Hiragino Kaku Gothic ProN","Noto Sans CJK JP",sans-serif';
    ctx.letterSpacing = "0px";
    const centre = (label: string, yCentre: number, spacing: number) => {
      ctx.letterSpacing = spacing.toFixed(2) + "px";
      const m = ctx.measureText(label);
      const correction =
        (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) * 0.5 || 0;
      ctx.fillText(label, x + spacing * 0.5, y + yCentre + correction, w - 48);
    };
    ctx.font = "900 " + (small ? 44 : 53) + "px " + font;
    const extra = Math.max(
      0,
      Math.min(12, (w - 46 - ctx.measureText(title).width) / title.length),
    );
    centre(title, small ? 31 : 40, extra);
    if (small) {
      ctx.font = "700 13px Arial,sans-serif";
      centre(small, 62, 4);
    }
  });
  // Byte-for-byte the same atlas size. Green carries the vertical
  // reading. Add rather than overwrite the red horizontal glyphs.
  ctx.globalCompositeOperation = "lighter";
  ctx.fillStyle = "#0f0";
  ctx.letterSpacing = "0px";
  const pitch = c.width / verticalCols,
    depth = c.height / verticalRows;
  storeKinds.forEach((kind, i) => {
    const x = ((i % verticalCols) + 0.5) * pitch;
    const y = (Math.floor(i / verticalCols) + 0.5) * depth;
    const letters = [...verticalCopy[kind]],
      space = Math.min(76, (depth * 0.78) / letters.length);
    const size = Math.min(68, space * 0.95);
    const font =
      /^(meal|pub|soba|bread|gift|book|fruit|bar|treat|flower)$/.test(kind)
        ? '"Hiragino Mincho ProN","Noto Serif CJK JP",serif'
        : '"Hiragino Kaku Gothic ProN","Noto Sans CJK JP",sans-serif';
    ctx.font = `800 ${size}px ${font}`;
    letters.forEach((ch, j) => {
      ctx.save();
      ctx.translate(x, y + (j - (letters.length - 1) * 0.5) * space);
      if (ch === "ー") ctx.rotate(Math.PI / 2);
      if ("ィェ".includes(ch)) ctx.translate(size * 0.065, -size * 0.09);
      const m = ctx.measureText(ch);
      ctx.fillText(
        ch,
        (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) * 0.5 || 0,
        (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) * 0.5 || 0,
        pitch * 0.81,
      );
      ctx.restore();
    });
  });
  ink = new T.CanvasTexture(c);
  ink.anisotropy = 4;
  return ink;
}
export function headerUV(
  kind: (typeof storeKinds)[number],
): [number, number, number, number] {
  const i = storeKinds.indexOf(kind),
    x = i % cols,
    y = Math.floor(i / cols);
  return [
    (x + 0.013) / cols,
    1 - (y + 0.966) / rows,
    (x + 0.987) / cols,
    1 - (y + 0.034) / rows,
  ];
}
export function lightbox(baked: T.Texture, redraw: () => void) {
  const material = new T.MeshStandardMaterial({
    map: lettering(),
    vertexColors: true,
    roughness: 0.46,
  });
  material.onBeforeCompile = (s) => {
    receiveBlockLight(s);
    s.uniforms.afterDark = night;
    s.uniforms.stockSheet = { value: baked };
    const patina = streetImage(
      "kokusai/concrete_wall_004Diffuse.webp",
      "#817766",
      redraw,
    );
    patina.wrapS = patina.wrapT = T.RepeatWrapping;
    s.uniforms.patina = { value: patina };
    s.fragmentShader =
      "uniform float afterDark;uniform sampler2D patina,stockSheet;\n" +
      s.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
        float lamp=0.;
        float relief=0.;
        float finish=.46;
        if(vMapUv.y<0.){
          vec2 paper=vec2(vMapUv.x*.25,(vMapUv.y+4.)/3.);
          vec3 menu=texture2D(stockSheet,paper).rgb;
          diffuseColor.rgb=textureSize(stockSheet,0).x>32 ? menu : vColor.rgb;
          finish=.63;
        }else if(vMapUv.x<0.){
          bool wood=vMapUv.x< -24.;
          vec2 p=vec2(vMapUv.x+(wood?32.:16.),vMapUv.y);
          float section=p.x/(wood?.094:1.045);
          float aa=max(fwidth(section),.0001);
          float seam=fract(section);
          float visible=1.-smoothstep(.17,.5,aa);
          float line=(1.-smoothstep(.0,(wood?.095:.009)+aa,min(seam,1.-seam)))*visible;
          float band=fract(sin(floor(section)*47.853)*769.46);
          vec3 ageing=texture2D(patina,p*(wood?vec2(1.04,.104):vec2(.39,.31))).rgb;
          float grain=dot(ageing,vec3(.22,.64,.14));
          float grime=1.-smoothstep(.02,.34,p.y+grain*.31);
          float damp=1.-smoothstep(1.46,2.26,p.y);
          float varyingPanel=(band-.5)*visible*(wood?.35:.061);
          float dye=clamp(.84+.65*grain,.73,1.28);
          diffuseColor.rgb=vColor.rgb*dye*(1.+varyingPanel)*(1.-line*(wood?.79:.6));
          diffuseColor.rgb*=vec3(.75,.71,.656)+.19*damp-.33*grime;
          finish=wood?.82:.6;
          relief=(seam<.5?-1.:1.)*line*.7;
        }else if(vMapUv.x>=1.){
          bool blade=vMapUv.x>=2.;
          bool inverse=vMapUv.x<3.;
          vec2 uv=vec2(fract(vMapUv.x),vMapUv.y);
          vec2 pitch=blade?vec2(${verticalCols}.0,${verticalRows}.0):vec2(${cols}.0,${rows}.0);
          vec2 local=fract(uv*pitch);
          vec2 edge=min(local,1.-local);
          float paint=dot(texture2D(map,uv).rg,blade?vec2(0.,1.):vec2(1.,0.));
          vec2 detailUv=local*(blade?vec2(.437,1.53):vec2(3.45,.88));
          vec3 sampleWall=texture2D(patina,detailUv).rgb;
          float grey=dot(sampleWall,vec3(.29,.55,.16));
          // Amber grime along bottom gasket, faded vinyl, hairlines near
          // the ends and dimmer corners between the diffuser and frame.
          float wear=(1.-smoothstep(.01,.16,local.y))*(.63-grey);
          vec2 physical=edge*(blade?vec2(1.,2.75):vec2(4.82,1.));
          float rim=smoothstep(.021,.115,min(physical.x,physical.y));
          float da=max(.001,fwidth(local.y));
          float line=(1.-smoothstep(.004,.007+da,abs(edge.y-.068)))*(1.-smoothstep(.011,.056,da));
          vec3 film=mix(vColor.rgb,vec3(.28,.257,.245),.047+.102*grey);
          vec3 bone=vec3(.852,.828,.724);
          vec3 base=mix(film,bone,inverse?max(paint,line):1.-max(paint,line));
          lamp=(.62+.3*rim+.031*cos(local.y*23.))*clamp(.91+grey*.28,.87,1.12);
          diffuseColor.rgb=base*lamp*(1.-vec3(.3,.38,.43)*wear);
          finish=.31+grey*.26+.12*wear;
        }else{
          float paint=texture2D(map,vMapUv).r;
          vec2 local=fract(vMapUv*vec2(${cols}.0,${rows}.0));
          float rim=smoothstep(0.,.11,min(local.y,1.-local.y));
          lamp=.91+.08*rim+.036*cos(local.x*34.);
          diffuseColor.rgb=mix(vec3(.87,.855,.796),vColor.rgb,paint)*lamp;
        }
      `,
        )
        .replace("#include <color_fragment>", "")
        .replace(
          "#include <roughnessmap_fragment>",
          "float roughnessFactor=finish;",
        )
        .replace(
          "#include <normal_fragment_begin>",
          `
          #include <normal_fragment_begin>
          normal=normalize(normal + cross(viewMatrix[1].xyz,normal)*relief);
        `,
        )
        .replace(
          "#include <emissivemap_fragment>",
          `
        totalEmissiveRadiance+=diffuseColor.rgb*(.09+afterDark*.98)*lamp;
      `,
        );
  };
  return material;
}
// Retain the actual camera, light direction and moving scene seen by
// the floors above. UVs are only used for the interior and glass mask.
export function shopGlass(doors: T.Texture, display: T.Texture) {
  const mat = new T.MeshStandardMaterial({
    map: doors,
    roughness: 0.57,
    vertexColors: true,
  });
  mat.onBeforeCompile = (s) => {
    shareGlazing(s);
    s.uniforms.stockDisplay = { value: display };
    s.vertexShader =
      "attribute vec4 stockRoom; varying vec4 storePos;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nstorePos=stockRoom;",
      );
    receiveBlockLight(s);
    Object.assign(s.uniforms, { rain: wet, afterDark: night, daylight: light });
    s.fragmentShader =
      "uniform sampler2D glazing; uniform vec3 daylight; uniform float rain,afterDark;\n" +
      s.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\n" + skyUv + "\n" + storeInterior,
        )
        .replace(
          "#include <map_fragment>",
          `
        // Keep the existing swatch until the door atlas is ready.
        bool servicePane=storePos.w<-.5 && textureSize(map,0).x>32;
        // The room uses the same atlas and a ray-dependent LOD instead of
        // the flat door photograph. Keep derivatives outside the branch.
        vec2 doorDx=dFdx(vMapUv), doorDy=dFdy(vMapUv);
        vec4 sampleGlass=servicePane?vec4(1.):textureGrad(map,vMapUv,doorDx,doorDy);
        diffuseColor.rgb*=sampleGlass.rgb;
        float shopWindow=clamp((1.-sampleGlass.a)*2.,0.,1.)*smoothstep(.245,.448,sampleGlass.a);
        float shopHeight=fract(vMapUv.y*4.);
        float shopAO=.58+.42*smoothstep(.04,.25,min(shopHeight,1.-shopHeight));
        float footprint=max(length(dFdx(storePos.xy)),length(dFdy(storePos.xy)));
        bool showroom=storePos.w>.5 && textureSize(stockDisplay,0).x>32;
        if(showroom||servicePane) shopWindow=1.;
        diffuseColor.rgb*=shopAO;
      `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
        #include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,.27-.085*rain,shopWindow);
      `,
        )
        .replace(
          "#include <emissivemap_fragment>",
          `
        if(servicePane){
          vec3 travel=inverseTransformDirection(-vViewPosition,viewMatrix);
          vec3 outside=inverseTransformDirection(normal,viewMatrix);
          vec3 interior=serviceInterior(map,travel,outside,footprint)*shopAO;
          // Keep the small luminaires and sunlit foliage below display white.
          vec3 peak=max(interior-.62,vec3(0.));
          interior-=peak*peak/(peak+.48);
          float kind=floor(-storePos.w);
          float key=floor(fract(-storePos.w)*128.+.5)/128.;
          // Etched glass stays fixed as the eye passes the furnishings.
          bool privateDesk=kind==3.||kind==4.||kind==8.;
          float blur=clamp(footprint*.52,.004,.25);
          float space=abs(storePos.y-(.855+.29*key));
          float span=storePos.z<0.?.047:privateDesk?.20+.17*key:kind==2.?.15:.046;
          float haze=1.-smoothstep(span-blur,span+blur,space);
          float line=1.-smoothstep(.004,.009+blur,abs(space-span-.046));
          float ink=.42*haze+.31*line;
          if(kind==1.||kind==6.)ink*=storePos.z<0.?.74:.27;
          vec3 light=mix(daylight,vec3(1.,.918,.773),afterDark);
          vec3 film=mix(vec3(.58,.66,.67),vec3(.82,.77,.67),key);
          shopWindow*=1.-.73*ink;
          diffuseColor.rgb=mix(interior*.123,film,ink);
          float incidence=clamp(-dot(travel,outside),0.,1.);
          float transmission=(1.-.79*pow(1.-incidence,5.))*(1.-ink);
          totalEmissiveRadiance+=light*(interior*transmission*(.47+.36*afterDark)+film*ink*.116);
        }else if(showroom) {
          vec4 decal=shopDecal(footprint);
          vec3 travel=inverseTransformDirection(-vViewPosition,viewMatrix);
          vec3 outside=inverseTransformDirection(normal,viewMatrix);
          vec3 interior=storeInteriorRay(travel,outside,footprint)*shopAO;
          diffuseColor.rgb=mix(interior*.123,decal.rgb,decal.a);
          totalEmissiveRadiance+=interior*(.37+.56*afterDark)*(1.-decal.a);
          shopWindow*=1.-.79*decal.a;
        }
        if(!servicePane){
          float shopY=dot(diffuseColor.rgb,vec3(.21,.72,.07));
          totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.84,.64)*
              (.11+afterDark*(.62+1.65*shopY));
        }
        if(shopWindow>.05){
          vec3 eyePos=-vViewPosition;
          vec3 ray=inverseTransformDirection(reflect(normalize(eyePos),normal),viewMatrix);
          vec3 reflection=glassClouds(glazing,ray,.7);
          ${reflectedStreet}
          float graz=1.-abs(dot(normalize(eyePos),normal));
          float reach=mix(.235+.06*rain,.82,pow(graz,5.))*shopWindow;
          diffuseColor.rgb*=1.-reach;
          totalEmissiveRadiance+=outdoor*daylight*daylight*vec3(.85,.967,1.)*reach*(1.-.67*afterDark);
        }
      `,
        );
  };
  return mat;
}
