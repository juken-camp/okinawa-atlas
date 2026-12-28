import * as T from "three";
import { light, wet } from "../light";
import { streetImage } from "../drive-assets";
import { soilTextures, soilSamples } from "../materials";
import { passages } from "./shelter.ts";
import { liningGeometry } from "./lining.ts";

const vary = "varying vec4 sectionM;varying float shadeM;\n";
function fields(s: T.WebGLProgramParametersWithUniforms) {
  s.vertexShader =
    "attribute vec4 crossSection;attribute float luminanceM;\n" +
    vary +
    s.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
    sectionM=crossSection;shadeM=luminanceM;`,
    );
  s.fragmentShader =
    vary +
    `
    uniform sampler2D concrete;
    float score(float d,float halfSize,float px) {
      float w=max(.0005,px);
      return min(1.,2.*halfSize/w)*clamp(.5+(halfSize-abs(d))/w,0.,1.);
    }
    float grain(vec2 p){
      vec3 a=fract(p.xyx*vec3(.1031,.1156,.1082));
      a+=dot(a,a.yzx+33.33);
      return fract((a.x+a.y)*a.z);
    }
    ` +
    s.fragmentShader;
}

// Faux indirect light. Tangential joints use station coordinates, not
// fragile screen-space lines. These finish layers model no traffic signs.
const interior = `
    float u=sectionM.x, h=sectionM.y, m=sectionM.z;
    float wall=1.-smoothstep(4.23,4.78,h);
    float side=abs(u);
    float y=wall*h+(1.-wall)*(8.-.58*side);
    vec2 uv=vec2(m,y);
    vec2 px=max(fwidth(uv),vec2(.0004));
    float dh=max(.0004,fwidth(h));
    float dx=max(.0004,fwidth(u));
    float mid=abs(mod(m,10.)-5.);
    float course=score(mid,.014,px.x);
    float slope=score(mid-.034,.009,px.x);
    float tile=abs(mod(m,.92)-.46);
    float split=score(tile,.004,px.x);
    float oozing=texture2D(concrete,vec2(m*.175,h*.12)).r;
    float rough=texture2D(concrete,uv/4.18).r;
    float run=texture2D(concrete,vec2(m*.75,h*.065)).r;
    float shade=clamp((rough-.21)*1.32+.97,.5,1.21);
    float streak=clamp(.68+run*1.7,.48,1.12);
    float drip=mix(1.,streak,smoothstep(1.5,3.8,h));
    float variety=.92+.14*grain(vec2(floor((m+5.)*.1),sign(u)));
    vec3 roof=vec3(.22,.21,.185)*drip*variety;
    float panel=1.-smoothstep(2.25,2.275,h);
    float courseY=abs(mod(h-.16,.35)-.175);
    float joints=score(courseY,.004,dh);
    vec3 tileFace=vec3(.51,.515,.47)*(.92+.12*grain(floor(vec2((m+.46)/.92,h/.35))));
    tileFace*=1.-.26*max(joints,split)*(1.-smoothstep(.015,.48,max(px.x,dh)));
    vec3 surface=mix(roof,tileFace,panel)*shade;
    surface*=1.-.51*course+.12*slope;
    float bar=score(h-2.31,.052,dh);
    surface=mix(surface,vec3(.094,.11,.12),bar);
    surface+=vec3(.13)*score(h-2.35,.013,dh);
    // Longitudinal conduit, its recessed supports and the lower plinth.
    float duct=score(h-3.42,.085,dh);
    float support=score(abs(mod(m+1.25,2.5)-1.25),.043,px.x)*score(h-3.37,.20,dh);
    surface*=1.-.46*max(support,score(h-3.34,.145,dh));
    surface=mix(surface,vec3(.27,.266,.245),duct);
    surface+=vec3(.21)*score(h-3.49,.014,dh);
    surface*=.21+.79*smoothstep(.09,.31,h);
    surface*=1.-.33*score(h-.21,.035,dh);
    float lightRow=side-1.932;
    float carrier=score(lightRow,.181,dx)*(1.-wall);
    float socket=score(abs(mod(m+5.,10.)-5.),.86,px.x)*carrier;
    surface*=1.-.51*carrier-.34*socket;
    float lamp=.5+.5*cos(.62831853*m);
    float spot=exp(-.24*lightRow*lightRow);
    vec3 reflected=vec3(.082,.09,.109);
    vec3 direct=vec3(.345,.27,.187)*(.14+.65*lamp*lamp)*(.4+.6*spot);
    vec3 daylight=outsideLight*shadeM*(.18+.31*shadeM*shadeM);
    vec3 bounce=mix(vec3(.47),vec3(1.),wall);
    diffuseColor.rgb=surface*(reflected+direct+daylight)*bounce;
    float focus=abs(mod(m+5.,10.)-5.);
    float glow=exp(-1.27*lightRow*lightRow-.46*focus*focus);
    diffuseColor.rgb+=vec3(.21,.157,.093)*glow*(1.-wall);
    diffuseColor.rgb*=clamp(.91+.46*oozing,.71,1.08);
`;

const masonry = `
    vec2 pointM=sectionM.xy;
    float m=sectionM.z;
    float wing=step(1.5,sectionM.w);
    vec2 uv=mix(pointM,vec2(m,pointM.y),wing);
    vec2 px=max(fwidth(uv),vec2(.001));
    vec2 unit=mix(vec2(.66,.28),vec2(1.48,.74),wing);
    float row=floor(uv.y/unit.y);
    vec2 joint=uv+vec2(.5*unit.x*mod(row,2.)*(1.-wing),0.);
    vec2 gap=abs(mod(joint+unit*.5,unit)-unit*.5);
    float beds=max(score(gap.x,.005,px.x),score(gap.y,.006,px.y));
    float lip=score(gap.y-.01,.008,px.y);
    float block=grain(floor(joint/unit));
    vec3 granules=texture2D(concrete,uv/4.73).rgb;
    vec3 matrix=vec3(.55,.531,.495)*(.71+1.2*granules.r);
    matrix*=.86+.24*block;
    matrix*=1.-.49*beds+.16*lip;
    float streak=texture2D(concrete,uv*vec2(.58,.11)).r;
    matrix*=.56+1.74*streak;
    float moss=texture2D(concrete,uv*vec2(.23,.085)).r;
    matrix*=mix(vec3(.64,.68,.57),vec3(1.),smoothstep(.068,.245,moss+.02*pointM.y));
    matrix*=.6+.4*smoothstep(0.,1.4,pointM.y);
    matrix*=mix(vec3(1.),vec3(.44,.46,.47),wing);
    if(sectionM.w>.5&&sectionM.w<1.5){
      vec2 local=vec2(m,pointM.x+pointM.y*sign(pointM.x))*.147;
      vec3 plants=soilSample(soilColour,local,vec2(1.,0.));
      vec3 rock=soilSample(soilColour,local*1.55,vec2(1.));
      vec3 turf=soilSample(soilColour,local.yx*2.,vec2(0.,0.));
      float cover=smoothstep(.067,.221,plants.g+turf.g*.45);
      matrix=mix(rock*vec3(.44,.446,.385),plants*vec3(.37,.74,.42),cover);
      matrix*=clamp(.45+turf.g*3.2,.42,1.16);
    }
    diffuseColor.rgb=matrix*shadeM*(1.-.22*wet);
`;

export function tunnels(scene: T.Scene, redraw: () => void) {
  const surface = new T.MeshStandardMaterial({
    side: T.DoubleSide,
    flatShading: true,
    roughness: 0.86,
  });
  const coating = new T.MeshBasicMaterial({ side: T.DoubleSide });
  function swatch() {
    const value = streetImage(
      "kokusai/concrete_pavementDiffuse.webp",
      "#bbbbba",
      redraw,
    );
    value.wrapS = value.wrapT = T.RepeatWrapping;
    return { value };
  }
  surface.onBeforeCompile = (s) => {
    fields(s);
    Object.assign(s.uniforms, soilTextures(redraw), {
      concrete: swatch(),
      wet,
    });
    s.fragmentShader =
      soilSamples +
      s.fragmentShader
        .replace("#include <map_fragment>", masonry)
        .replace(
          "#include <roughnessmap_fragment>",
          "#include <roughnessmap_fragment>\nroughnessFactor-=wet*.25;",
        );
  };
  coating.onBeforeCompile = (s) => {
    fields(s);
    Object.assign(s.uniforms, { concrete: swatch(), outsideLight: light });
    s.fragmentShader =
      "uniform vec3 outsideLight;\n" +
      s.fragmentShader.replace("#include <map_fragment>", interior);
  };
  const lining = new T.Mesh(new T.BufferGeometry(), coating);
  const face = new T.Mesh(new T.BufferGeometry(), surface);
  lining.name = "road-lining";
  face.name = "road-portals";
  face.castShadow = face.receiveShadow = true;
  for (const part of [lining, face]) {
    part.scale.setScalar(1 / 69);
    part.visible = false;
  }
  let blend: { value: number } | undefined;
  const show = () => {
    const eye = (blend?.value ?? 0) < 0.022;
    lining.visible = eye && !!lining.geometry.index?.count;
    face.visible = eye && !!face.geometry.index?.count;
  };
  return {
    show,
    update(
      g: T.BufferGeometry,
      at: (t: number) => T.Vector3,
      length: number,
      focus: number,
    ) {
      const spans = passages(g, length, focus);
      if (!spans.length) {
        if (lining.parent) {
          for (const part of [lining, face]) {
            part.removeFromParent();
            part.geometry.dispose();
            part.geometry = new T.BufferGeometry();
            part.visible = false;
          }
          lining.userData.walkWalls = [];
          blend = undefined;
        }
        return;
      }
      if (!lining.parent) scene.add(lining, face);
      const active = scene.children.find(
        (x) => x instanceof T.Mesh && x.geometry === g,
      ) as T.Mesh | undefined;
      blend =
        active && !Array.isArray(active.material)
          ? active.material.userData.overhead
          : undefined;
      const { liner, outside } = liningGeometry(g, at, length, focus, spans);
      for (const [mesh, shell] of [
        [lining, liner],
        [face, outside],
      ] as const) {
        mesh.geometry.dispose();
        mesh.geometry = shell.bake();
        mesh.position.set(shell.ox, 0, shell.oz);
      }
      lining.userData.walkWalls = liner.walls;
      show();
    },
    dispose() {
      for (const mesh of [lining, face]) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
