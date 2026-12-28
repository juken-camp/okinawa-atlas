import * as T from "three";
import { wet } from "./light";

// Intersect the view-dependent reflection with the two baked elevations.
// A static probe avoids rendering six extra cameras per car on mobile.
// This is local to the street. Dynamic objects are intentionally excluded.
export function streetReflection(
  root: T.Group,
  probe: T.Texture | null,
  evening: { value: number },
) {
  const inverse = root.matrixWorld.clone().invert();
  const enabled = { value: 1 };
  const done = new Set<T.Material>();
  function install(m: T.Material, weight: string, blur: number) {
    if (!probe || done.has(m)) return;
    done.add(m);
    const patch = m.onBeforeCompile.bind(m);
    const key = m.customProgramCacheKey();
    m.customProgramCacheKey = () => key + "/local/" + weight + "/" + blur;
    m.onBeforeCompile = (shader, renderer) => {
      patch(shader, renderer);
      Object.assign(shader.uniforms, {
        streetFrame: { value: inverse },
        streetProbe: { value: probe },
        streetNight: evening,
        rainFilm: wet,
        hasStreet: enabled,
      });
      shader.fragmentShader =
        `
    uniform mat4 streetFrame;
    uniform sampler2D streetProbe;
    uniform float streetNight,rainFilm,hasStreet;
   ` +
        shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          `
    float strength=(${weight})*hasStreet;
    if(strength>.001){
      vec3 viewRay=normalize(vViewPosition);
      vec3 localPos=(streetFrame*vec4(cameraPosition-(vec4(vViewPosition,0.)*viewMatrix).xyz,1.)).xyz;
      vec3 bounce=normalize(mat3(streetFrame)*(vec4(reflect(-viewRay,normal),0.)*viewMatrix).xyz);
      bool east=bounce.x>0.;
      float run=((east?8.:-13.)-localPos.x)/((east?1.:-1.)*max(.04,abs(bounce.x)));
      vec3 hit=localPos+run*bounce;
      float endFade=smoothstep(0.,15.,min(-hit.z,640.+hit.z));
      float valid=step(.0,run)*endFade*(1.-smoothstep(70.,155.,run));
      vec2 coord=vec2(east?1.+hit.z/640.:-hit.z/640.,(east?0.:.5)+.5*clamp((hit.y+2.)/40.,.02,.98));
      vec4 sampleWall=textureLod(streetProbe,coord,${blur.toFixed(2)}+min(2.,length(vViewPosition)));
      vec3 ambientSky=mix(vec3(.59,.76,.97),vec3(.078,.34,.76),smoothstep(.05,.69,bounce.y));
      ambientSky=mix(ambientSky,vec3(.47,.57,.67),rainFilm);
      float mask=sampleWall.a*(1.-smoothstep(34.,38.,hit.y));
      vec3 bounceColor=mix(ambientSky,sampleWall.rgb,mask);
      bounceColor=mix(vec3(.069,.056,.053),bounceColor,smoothstep(-.19,.05,bounce.y));
      bounceColor*=mix(vec3(1.),vec3(.21,.17,.155),streetNight);
      float edge=pow(clamp(1.-dot(normal,viewRay),0.,1.),3.);
      outgoingLight=mix(outgoingLight,bounceColor,valid*strength*(.64+.36*edge));
    }
    #include <opaque_fragment>
   `,
        );
    };
  }
  return { install, enabled };
}
