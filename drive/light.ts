import { skyGlow } from "./block-light.ts";
import { portalLight } from "./enclosure";
import { nightLights } from "./emitters";
import { nextGust } from "./breeze";
import * as T from "three";
import { reflectedSky, skyOffset, skyUv, sunDirection } from "./sun";
import { streetShadow } from "./street-shadow.ts";
import { readSky } from "./environment.ts";
import { preparing, streetImage } from "./drive-assets.ts";
import { shower } from "./shower";
import { wetGlass } from "./windshield";
import { night, evening } from "./day-cycle.ts";
export { night, evening };
export const light = { value: new T.Vector3(1, 1, 1) },
  wet = { value: 0 };
export function sky(
  scene: T.Scene,
  dome: T.Mesh<T.SphereGeometry, T.MeshBasicMaterial>,
  redraw: () => void,
) {
  const sun = scene.children.find(
    (x) => x instanceof T.DirectionalLight,
  ) as T.DirectionalLight;
  const ambient = scene.children.find(
    (x) => x instanceof T.AmbientLight,
  ) as T.AmbientLight;
  // Warm bounce off pale concrete below, cooler sky fill above.
  const bounce = new T.HemisphereLight(0xe6efff, 0xf0be91, 0);
  const urban = { value: 0 },
    amberMist = new T.Color(0x48433b);
  dome.material.toneMapped = false;
  const mode = document.querySelector("#weather") as HTMLSelectElement;
  const { rain, update: precipitation } = shower();
  const look = new T.Vector3();
  let glass: ReturnType<typeof wetGlass> | undefined;
  function dryGlass() {
    if (!glass) return;
    scene.remove(glass.mesh);
    glass.dispose();
    glass = undefined;
  }
  // Scene distances here are in 69 m units. Inverse distance from the
  // camera would clip skin and shirts to pure white within a few metres.
  // A finite beam on the grille faces the route even during free look.
  let streetSources: ReturnType<typeof nightLights> | undefined;
  const beams = new T.SpotLight(0xfff1d3, 0, 0.91, 0.62, 0.77, 0);
  let active = false,
    prev = 0;
  const mobile = matchMedia("(max-width: 850px)").matches;
  sun.shadow.mapSize.setScalar(mobile ? 512 : 1024);
  Object.assign(sun.shadow.camera, {
    left: -0.96,
    right: 0.96,
    top: 0.96,
    bottom: -0.96,
    near: 0.1,
    far: 7,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = mobile ? -0.00018 : -0.000095;
  sun.shadow.normalBias = mobile ? 0.00067 : 0.00043;
  const projectShadow = streetShadow(mobile);
  const sunlight = { value: sunDirection(false, false) };
  const dusk = { value: 0 };
  dome.material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      dusk,
      wet,
      night,
      urban,
      sunlight,
      skyOffset,
    });
    shader.vertexShader =
      "varying vec3 ray;\n" +
      shader.vertexShader
        .replace(
          "#include <project_vertex>",
          "#include <project_vertex>\ngl_Position.z=gl_Position.w;",
        )
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nray=position;",
        );
    shader.fragmentShader =
      "uniform float night,wet,dusk,urban; uniform vec3 sunlight; varying vec3 ray;\n" +
      shader.fragmentShader
        .replace("#include <common>", "#include <common>\n" + skyUv)
        .replace(
          "#include <map_fragment>",
          "diffuseColor *= textureLod(map,domeUV(normalize(ray)),0.);",
        )
        .replace(
          "#include <opaque_fragment>",
          `vec3 r=normalize(ray);
   float band=exp(-abs(r.y)*4.);
   float cloud=dot(outgoingLight,vec3(.25,.6,.15));
   float midday=(1.-wet)*(1.-dusk)*(1.-night);
   outgoingLight=mix(outgoingLight,outgoingLight*vec3(.88,1.18,1.09),midday);
   float toward=max(0.,dot(r,sunlight));
   float glare=pow(toward,4.);
   outgoingLight=mix(outgoingLight,vec3(.705,.815,.898),(.59+.12*glare)*midday*exp(-abs(r.y)*9.));
   // The wet preset already contains a radiance-compressed overcast
   // panorama. A pale band softens the horizon into the rain haze.
   outgoingLight=mix(outgoingLight,vec3(.72,.78,.81),wet*(.53+.13*glare)*exp(-abs(r.y)*8.));
   outgoingLight=mix(outgoingLight,vec3(.91,.33,.123)*(.51+cloud),band*dusk*.45);
   // Soft tropical haze, with a silver lining around bright cloud edges.
   float sun=length(r-sunlight);
   float radiance=.091*glare+.79*exp(-sun*10.)+1.75*exp(-sun*42.);
   outgoingLight+=mix(vec3(1.,.954,.838),vec3(1.,.56,.245),dusk)
        *(midday*.84+dusk)*(radiance*(.8+.47*cloud)+2.4*(1.-smoothstep(.009,.015,sun)));
   outgoingLight+=night*band*vec3(.014,.024,.055);
   // Urban sky glow is strongest in the humid layer at the horizon.
   outgoingLight+=urban*exp(-abs(r.y)*5.8)*(.47+cloud)*vec3(.114,.078,.033);
   #include <opaque_fragment>`,
        );
  };
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let street = false,
    openDensity = 0;
  const air = new T.Color(),
    interior = new T.Color(0x414956);
  // Ignore stale image or probe completions when switching rapidly.
  // The dome, glazing and vehicle glass share one texture slot.
  let generation = 0;
  function illumination(overcast: boolean) {
    const id = ++generation;
    const surface = overcast
      ? streetImage("overcast.webp", "#c4ced2", redraw)
      : streetImage("trip-sky.webp", "#87d9fc", redraw);
    surface.wrapS = T.RepeatWrapping;
    dome.material.map = surface;
    reflectedSky.value = surface;
    preparing(
      readSky(overcast)
        .then((texture) => {
          if (!active || generation !== id) return;
          scene.environment = texture;
          redraw();
        })
        .catch(() => {
          // Keep the last available probe or the base ambient light.
        }),
    );
  }
  function apply() {
    const w = mode.value;
    dusk.value = +(w === "sunset");
    wet.value = +(w === "rain");
    night.value = +(w === "night");
    evening.value = night.value + 0.23 * dusk.value;
    sunlight.value.copy(sunDirection(street, !!dusk.value));
    const meridian = -Math.atan2(sunlight.value.z, sunlight.value.x);
    skyOffset.value.set(meridian / (2 * Math.PI), dusk.value ? 0 : 0.5);
    scene.environmentRotation.y =
      meridian + (wet.value ? 0 : 2 * Math.PI * 0.0952);
    illumination(!!wet.value);
    if (!wet.value) dryGlass();
    const sunset = w === "sunset",
      dark = night.value,
      r = wet.value;
    light.value.set(
      ...((dark
        ? [0.22, 0.31, 0.49]
        : sunset
          ? [1, 0.72, 0.57]
          : r
            ? [0.78, 0.82, 0.86]
            : [1, 1, 1]) as [number, number, number]),
    );
    ambient.intensity = dark ? 0.56 : r ? 0.52 : sunset ? 1.45 : 2.03;
    ambient.color.set(dark ? 0x789ce3 : r ? 0xd4e0ed : 0xfffaff);
    sun.castShadow = !dark && !r;
    sun.color.set(sunset ? 0xffa65d : dark ? 0xbcd9ff : 0xfffaea);
    sun.intensity = dark ? 0.28 : r ? 0.32 : sunset ? 2.3 : 1.55;
    dome.material.color.set(
      dark ? 0x112245 : sunset ? 0xffaf87 : r ? 0xeff5ff : 0xffffff,
    );
    scene.fog = new T.FogExp2(
      dark ? 0x162642 : r ? 0xbecbd5 : sunset ? 0xf6c395 : 0xc4dbeb,
      street
        ? r
          ? 0.55
          : dark
            ? 0.36
            : sunset
              ? 0.32
              : 0.255
        : r
          ? 0.4
          : dark
            ? 0.26
            : sunset
              ? 0.186
              : 0.149,
    );
    openDensity = scene.fog.density;
    air.copy(scene.fog.color);
    scene.environmentIntensity = dark ? 0.12 : r ? 0.51 : sunset ? 0.65 : 0.9;
    bounce.intensity = dark ? 0 : r ? 0.24 : sunset ? 0.39 : 0.59;
    urban.value = 0;
    bounce.color.set(dark ? 0xffebc8 : 0xe6efff);
    bounce.groundColor.set(dark ? 0xffd29f : r ? 0xb1b9ba : 0xf0be91);
    if (!dark && !r) {
      ambient.color.set(0xcbd9f3);
      ambient.intensity = sunset ? 0.32 : 0.21;
      scene.environmentIntensity = sunset ? 0.295 : 0.415;
      sun.intensity = sunset ? 3.47 : 4.03;
    }

    redraw();
  }
  mode.onchange = apply;
  return {
    start(pilot = false) {
      street = pilot;
      const radius = pilot ? 0.49 : 0.56;
      Object.assign(sun.shadow.camera, {
        left: -radius,
        right: radius,
        top: radius,
        bottom: -radius,
      });
      sun.shadow.camera.updateProjectionMatrix();
      active = true;
      scene.add(bounce, sun.target, beams, beams.target, rain);
      apply();
    },
    frame(
      cam: T.Camera,
      now: number,
      playing: boolean,
      _high: boolean, // Fade with the actual camera lift, even when reversing mid-flight.
      lift: number,
      deck: number,
      driving: boolean,
      travel: T.Vector3,
      grade: number,
      shelter = 0,
      dashboard = false,
    ) {
      const p = cam.position,
        dir = cam.getWorldDirection(look);
      projectShadow(
        sun,
        p,
        dir,
        sunlight.value,
        deck,
        lift,
        street,
        1 / cam.projectionMatrix.elements[0],
      );
      if (night.value) {
        const a = skyGlow(p.x * 69, p.z * 69) * (1 - shelter);
        urban.value = a;
        bounce.intensity = a * 0.132;
        scene.environmentIntensity = 0.12 + a * 0.034;
      }
      const exposure = portalLight(shelter, lift, night.value);
      beams.intensity = driving ? exposure.beam : 0;
      if (scene.fog instanceof T.FogExp2) {
        const aligned = shelter * (1 - lift);
        scene.fog.color
          .copy(air)
          .lerp(amberMist, urban.value * 0.77)
          .lerp(interior, 0.79 * aligned);
        scene.fog.density = openDensity * (1 - 0.51 * aligned);
      }
      beams.position.copy(p).addScaledVector(travel, 0.012);
      beams.position.y = deck + 0.016;
      beams.target.position.copy(beams.position).add(travel);
      beams.target.position.y = beams.position.y + grade - 0.027;
      const dt =
        playing && !still.matches && prev
          ? Math.max(0, Math.min(0.1, (now - prev) / 1000))
          : 0;
      if (dt) nextGust(dt, !!wet.value);
      precipitation(p, deck, wet.value * exposure.drops, dt);
      const onGlass = driving && dashboard ? wet.value * exposure.drops : 0;
      if (onGlass && !glass) {
        glass = wetGlass();
        scene.add(glass.mesh);
      }
      glass?.update(onGlass, dt);
      prev = now;
      if (night.value && !streetSources && !street) {
        streetSources = nightLights(scene, mobile);
        streetSources.start();
      }
      if (streetSources) {
        const local = streetSources.update(
          cam,
          night.value * (1 - shelter),
          lift,
        );
        return {
          ...local,
          shopLights: streetSources.shopLights,
          city: urban.value,
        };
      }
    },
    stop() {
      active = false;
      ++generation;
      dryGlass();
      streetSources?.dispose();
      streetSources = undefined;
      scene.remove(bounce, rain, sun.target, beams, beams.target);
      scene.environment = null;
      scene.environmentIntensity = 1;
      scene.environmentRotation.y = 0;
      sun.castShadow = false;
      sun.position.set(-5, 7, -4);
      sun.target.position.set(0, 0, 0);
      sun.target.updateMatrixWorld();
      sun.color.set(0xffffff);
      sun.intensity = 1.3;
      ambient.intensity = 2.15;
      ambient.color.set(0xffffff);
      light.value.set(1, 1, 1);
      night.value = evening.value = wet.value = 0;
    },
  };
}
