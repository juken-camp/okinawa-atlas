import { lensGain } from "./sky-meter.ts";
import { skyGlow, shadeFromHere } from "./block-light.ts";
import { portalLight } from "./enclosure";
import { nightLights } from "./emitters";
import { nextGust } from "./breeze";
import * as T from "three";
import {
  fillDirection,
  reflectedSky,
  skyOffset,
  skyUv,
  sunDirection,
  sunlight,
  solarRay,
  lowSun,
} from "./sun";
import type { SolarSample } from "./solar-time.ts";
import { streetShadow } from "./street-shadow.ts";
import { readSky } from "./environment.ts";
import { preparing, streetImage } from "./drive-assets.ts";
import { shower } from "./shower";
import { wetGlass } from "./windshield";
import { night, evening } from "./day-cycle.ts";
export { night, evening };
export const gain = { value: 0 };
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
  let active = false;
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
  const dusk = { value: 0 };
  dome.material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      dusk,
      wet,
      night,
      urban,
      sunlight,
      skyOffset,
      solarRay,
      lowSun,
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
          "diffuseColor *= streetSky(map,normalize(ray),0.);",
        )
        .replace(
          "#include <opaque_fragment>",
          `vec3 r=normalize(ray);
   float band=exp(-abs(r.y)*4.);
   float cloud=dot(outgoingLight,vec3(.25,.6,.15));
   float midday=(1.-wet)*(1.-dusk)*(1.-night);
   // Cool only the blue part of the sky. Bright clouds stay neutral.
   float clearDay=midday*(1.-smoothstep(.16,.79,outgoingLight.r));
   outgoingLight*=mix(vec3(1.),vec3(.92,1.135,1.04),clearDay);
   float disc=solarRay.w<0.?1.:solarRay.w;
   vec3 key=solarRay.w<0.?sunlight:solarRay.xyz;
   float toward=max(0.,dot(r,key));
   float glare=pow(toward,4.);
   outgoingLight=mix(outgoingLight,vec3(.705,.815,.898),(.59+.12*glare)*midday*exp(-abs(r.y)*9.));
   // The wet preset already contains a radiance-compressed overcast
   // panorama. A pale band softens the horizon into the rain haze.
   outgoingLight=mix(outgoingLight,vec3(.72,.78,.81),wet*(.53+.13*glare)*exp(-abs(r.y)*8.));
   float duskPlate=solarRay.w<0.?dusk:0.;
   // Soft tropical haze, with a silver lining around bright cloud edges.
   float sun=length(r-key);
   float radiance=.091*glare+.79*exp(-sun*10.)+1.75*exp(-sun*42.);
   vec3 sunColour=solarRay.w<0.?mix(vec3(1.,.954,.838),vec3(1.,.56,.245),dusk)
      : mix(vec3(1.),vec3(1.,lowSun.xy),.91);
   outgoingLight+=sunColour
        *disc*(midday*.84+dusk)*(radiance*(.8+.47*cloud)+2.4*(1.-smoothstep(.009,.015,sun)));
   // Preserve gradation where the halo meets bright clouds without
   // taking the white core out of the sun itself.
   vec3 over=max(outgoingLight-.76,vec3(0.));
   outgoingLight-=(midday+duskPlate)*smoothstep(.012,.036,sun)*(over*over/(.24+over));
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
  let previous: SolarSample | undefined,
    baseBounce = 0,
    baseEnv = 0;
  const midAir = new T.Color(),
    deepAir = new T.Color();
  function apply(w: string) {
    previous = undefined;
    dusk.value = +(w === "sunset");
    wet.value = +(w === "rain");
    night.value = +(w === "night");
    evening.value = night.value + 0.23 * dusk.value;
    sunlight.value.copy(
      night.value || wet.value
        ? fillDirection(street)
        : sunDirection(street, !!dusk.value),
    );
    const { x, y, z } = sunlight.value;
    solarRay.value.set(x, y, z, -1);
    // Illustrative maritime evening. Use the same low-sun transmission
    // ratios on the clouds as on the disc, including after clock mode.
    if (dusk.value) lowSun.value.set(0.56, 0.245, 1, 1);
    const meridian = -Math.atan2(z, x);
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
      dark ? 0x112245 : r ? 0xeff5ff : 0xffffff,
    );
    scene.fog = new T.FogExp2(
      dark ? 0x162642 : r ? 0xbecbd5 : sunset ? 0xd1bba8 : 0xc4dbeb,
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

    baseBounce = bounce.intensity;
    baseEnv = scene.environmentIntensity;
    redraw();
  }
  function position(s: SolarSample) {
    if (previous === s) return;
    if (!previous) {
      if (wet.value) {
        wet.value = 0;
        dryGlass();
        illumination(false);
      }
      skyOffset.value.set(0, 0.5);
    }
    previous = s;
    const { x, y, z, warm, dark, disk, rooms, fill, key } = s;
    solarRay.value.set(x, y, z, disk);
    const { green, blue, cloudLight } = s.beam;
    lowSun.value.set(green, blue, cloudLight, warm);
    night.value = dark;
    evening.value = rooms;
    dusk.value = warm * (1 - dark);
    // Never place the night fill underneath the mesh. Fade the actual
    // directional light to zero before changing to diffuse blue moonlight.
    if (key > 0) sunlight.value.set(x, y, z);
    else sunlight.value.copy(fillDirection(street));
    sun.castShadow = key > 0;
    sun.color
      .setRGB(1, 0.956 * green, 0.88 * blue)
      .lerp(deepAir.set(0xbcd9ff), dark);
    sun.intensity = key * (4.03 - 0.56 * warm) + 0.28 * dark * (1 - fill);
    // A stable diffuse sky at the zenith. Specular sun comes from the
    // moving directional light and the analytical clear-sky lobe.
    scene.environmentRotation.y = 2 * Math.PI * 0.0952;
    light.value
      .set(1, 1 - 0.28 * warm, 1 - 0.43 * warm)
      .lerp(look.set(0.22, 0.31, 0.49), dark);
    ambient.color.set(0xcbd9f3).lerp(midAir.set(0x789ce3), dark);
    ambient.intensity = (0.21 + 0.11 * warm) * fill + 0.56 * (1 - fill);
    dome.material.color.set(0xffffff).lerp(deepAir.set(0x192749), dark);
    air
      .set(0xc4dbeb)
      .lerp(midAir.set(0xd1bba8), warm)
      .lerp(deepAir.set(0x162642), dark);
    openDensity = street
      ? (0.255 + 0.065 * warm) * (1 - dark) + 0.36 * dark
      : (0.149 + 0.037 * warm) * (1 - dark) + 0.26 * dark;
    baseEnv = scene.environmentIntensity =
      (0.415 - 0.12 * warm) * fill + 0.12 * (1 - fill);
    baseBounce = bounce.intensity = (0.59 - 0.2 * warm) * fill;
    bounce.color.set(0xe6efff).lerp(midAir.set(0xffebc8), dark);
    bounce.groundColor.set(0xf0be91).lerp(midAir.set(0xffd29f), dark);
    urban.value = 0;
  }
  return {
    apply,
    position,
    start(pilot = false, weather = "sun") {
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
      apply(weather);
    },
    frame(
      cam: T.Camera,
      weatherSeconds: number,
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
        const a = skyGlow(p.x * 69, p.z * 69) * (1 - shelter) * night.value;
        urban.value = a;
        bounce.intensity = baseBounce + a * 0.132;
        scene.environmentIntensity = baseEnv + a * 0.034;
      }
      // Read the existing CPU-side roof field. No cross-origin pixel
      // reads or GPU sync; don't amplify the pilot's baked daylight.
      gain.value = street || !sun.castShadow
        ? 0
        : lensGain(
            shadeFromHere(p, dir, sunlight.value),
            sunlight.value.y,
            shelter,
            lift,
            wet.value,
            night.value,
          );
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
      const dt = still.matches ? 0 : weatherSeconds;
      if (dt) nextGust(dt, !!wet.value);
      precipitation(p, deck, wet.value * exposure.drops, dt);
      const onGlass = driving && dashboard ? wet.value * exposure.drops : 0;
      if (onGlass && !glass) {
        glass = wetGlass();
        scene.add(glass.mesh);
      }
      glass?.update(onGlass, dt);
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
      previous = undefined;
      solarRay.value.w = -1;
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
