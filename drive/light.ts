import { portalLight } from "./enclosure";
import { nightLights } from "./emitters";
import { nextGust } from "./breeze";
import * as T from "three";
import { lightGrid, skyOffset, skyUv, sunDirection } from "./sun";
import { readSky } from "./environment.ts";
import { preparing } from "./drive-assets.ts";
export const light = { value: new T.Vector3(1, 1, 1) },
  wet = { value: 0 },
  night = { value: 0 };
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
  dome.material.toneMapped = false;
  const mode = document.querySelector("#weather") as HTMLSelectElement;
  const rainGeometry = new T.BufferGeometry();
  const drops = new Float32Array(450 * 6);
  for (let i = 0; i < drops.length; i += 6) {
    const x = Math.random() - 0.5,
      y = Math.random() * 0.45,
      z = Math.random() - 0.5;
    drops.set([x, y, z, x + 0.0006, y + 0.012, z], i);
  }
  const attribute = new T.BufferAttribute(drops, 3);
  rainGeometry.setAttribute("position", attribute);
  const rain = new T.LineSegments(
    rainGeometry,
    new T.LineBasicMaterial({
      color: 0xe6f5ff,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    }),
  );
  rain.renderOrder = 13;
  rain.frustumCulled = false;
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
  const snapShadow = lightGrid();
  const sunlight = { value: sunDirection(false, false) };
  const dusk = { value: 0 };
  dome.material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { dusk, wet, night, sunlight, skyOffset });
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
      "uniform float night,wet,dusk; uniform vec3 sunlight; varying vec3 ray;\n" +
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
   outgoingLight=mix(outgoingLight,vec3(.22,.28,.35)*(.38+cloud),wet);
   outgoingLight=mix(outgoingLight,vec3(.91,.33,.123)*(.51+cloud),band*dusk*.45);
   // Soft tropical haze, with a silver lining around bright cloud edges.
   float sun=length(r-sunlight);
   float radiance=.091*glare+.79*exp(-sun*10.)+1.75*exp(-sun*42.);
   outgoingLight+=mix(vec3(1.,.954,.838),vec3(1.,.56,.245),dusk)
        *(midday*.84+dusk)*(radiance*(.8+.47*cloud)+2.4*(1.-smoothstep(.009,.015,sun)));
   outgoingLight+=night*band*vec3(.014,.024,.055);
   #include <opaque_fragment>`,
        );
  };
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let street = false, openDensity = 0;
  const air = new T.Color(), interior = new T.Color(0x414956);
  function apply() {
    const w = mode.value;
    dusk.value = +(w === "sunset");
    wet.value = +(w === "rain");
    night.value = +(w === "night");
    sunlight.value.copy(sunDirection(street, !!dusk.value));
    const meridian = -Math.atan2(sunlight.value.z, sunlight.value.x);
    skyOffset.value.set(meridian / (2 * Math.PI), dusk.value ? 0 : 0.5);
    scene.environmentRotation.y = meridian + 2 * Math.PI * 0.0952;
    const sunset = w === "sunset",
      dark = night.value,
      r = wet.value;
    light.value.set(
      ...((dark
        ? [0.22, 0.31, 0.49]
        : sunset
          ? [1, 0.72, 0.57]
          : r
            ? [0.57, 0.66, 0.75]
            : [1, 1, 1]) as [number, number, number]),
    );
    ambient.intensity = dark ? 0.56 : r ? 1.35 : sunset ? 1.45 : 2.03;
    ambient.color.set(dark ? 0x789ce3 : r ? 0xb3c8da : 0xfffaff);
    sun.castShadow = !dark && !r;
    sun.color.set(sunset ? 0xffa65d : dark ? 0xbcd9ff : 0xfffaea);
    sun.intensity = dark ? 0.28 : r ? 0.42 : sunset ? 2.3 : 1.55;
    dome.material.color.set(
      dark ? 0x112245 : sunset ? 0xffaf87 : r ? 0x8b99a9 : 0xffffff,
    );
    scene.fog = new T.FogExp2(
      dark ? 0x162642 : r ? 0x96aabc : sunset ? 0xf6c395 : 0xc4dbeb,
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
    scene.environmentIntensity = dark ? 0.12 : r ? 0.45 : sunset ? 0.65 : 0.9;
    bounce.intensity = dark ? 0 : r ? 0.19 : sunset ? 0.39 : 0.59;
    if (!dark && !r) {
      ambient.color.set(0xcbd9f3);
      ambient.intensity = sunset ? 0.32 : 0.21;
      scene.environmentIntensity = sunset ? 0.295 : 0.415;
      sun.intensity = sunset ? 3.47 : 4.03;
    }

    rain.visible = !!r;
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
      // Leave the daylight fill in place when this optional asset is absent.
      preparing(
        readSky()
          .then((texture) => {
            if (active) {
              scene.environment = texture;
              redraw();
            }
          })
          .catch(() => {}),
      );
      apply();
    },
    frame(
      cam: T.Camera,
      now: number,
      playing: boolean,
      high: boolean,
      lift: number,
      deck: number,
      driving: boolean,
      travel: T.Vector3,
      grade: number,
      shelter = 0,
    ) {
      const p = cam.position,
        dir = cam.getWorldDirection(new T.Vector3());
      // Keep the shadow budget on the visible street instead of behind us.
      // Keep the light frustum on the road as the eye climbs 114 metres.
      // Expand the same depth texture, preserving the ground-level texel size.
      const radius = (street ? 0.49 : 0.56) + lift * (mobile ? 0.93 : 1.56);
      const shadow = sun.shadow.camera;
      if (shadow.right !== radius) {
        shadow.left = shadow.bottom = -radius;
        shadow.right = shadow.top = radius;
        shadow.updateProjectionMatrix();
      }
      sun.target.position.copy(p).addScaledVector(dir, 0.21 * (1 - lift));
      if (lift > 0) sun.target.position.y = deck + 0.024;
      snapShadow(
        sun.target.position,
        sunlight.value,
        (2 * radius) / sun.shadow.mapSize.x,
      );
      sun.position
        .copy(sun.target.position)
        .addScaledVector(sunlight.value, 3.49);
      const exposure = portalLight(shelter, lift, night.value);
      beams.intensity = driving ? exposure.beam : 0;
      if (scene.fog instanceof T.FogExp2) {
        const aligned = shelter * (1 - lift);
        scene.fog.color.copy(air).lerp(interior, 0.79 * aligned);
        scene.fog.density = openDensity * (1 - 0.51 * aligned);
      }
      beams.position.copy(p).addScaledVector(travel, 0.012);
      beams.position.y = deck + 0.016;
      beams.target.position.copy(beams.position).add(travel);
      beams.target.position.y = beams.position.y + grade - 0.027;
      rain.position.copy(p);
      rain.position.y -= 0.16;
      rain.material.opacity = 0.45 * exposure.drops;
      rain.visible = !!wet.value && !high && rain.material.opacity > 0.001;
      if (playing && !still.matches && prev)
        nextGust(Math.min(0.1, (now - prev) / 1000), !!wet.value);
      if (playing && rain.visible) {
        const d = Math.min(0.1, (now - prev) / 1000) * 0.28;
        for (let i = 1; i < drops.length; i += 6) {
          drops[i] = (drops[i] + 0.45 - d) % 0.45;
          drops[i + 3] = drops[i] + 0.012;
        }
        attribute.needsUpdate = true;
      }
      prev = now;
      if (night.value && !streetSources && !street) {
        streetSources = nightLights(scene);
        streetSources.start();
      }
      return streetSources?.update(cam, night.value, lift);
    },
    stop() {
      active = false;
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
      night.value = wet.value = 0;
    },
  };
}
