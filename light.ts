import * as T from "three";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
export const light = { value: new T.Vector3(1, 1, 1) },
  wet = { value: 0 },
  night = { value: 0 };
let hdr: T.Texture | undefined;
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
  const beams = new T.SpotLight(0xffefc1, 0, 1.24, 0.66, 0.68, 1);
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
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.001;
  const dusk = { value: 0 };
  dome.material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { dusk, wet, night });
    shader.vertexShader =
      "varying vec3 ray;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nray=position;",
      );
    shader.fragmentShader =
      "uniform float night,wet,dusk; varying vec3 ray;\n" +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `vec3 r=normalize(ray);
   float band=exp(-abs(r.y)*4.);
   float cloud=dot(outgoingLight,vec3(.25,.6,.15));
   float midday=(1.-wet)*(1.-dusk)*(1.-night);
   outgoingLight=mix(outgoingLight,mix(vec3(cloud),outgoingLight,.79),midday);
   outgoingLight=mix(outgoingLight,vec3(.76,.85,.91),.51*midday*exp(-abs(r.y)*8.5));
   outgoingLight=mix(outgoingLight,vec3(.22,.28,.35)*(.38+cloud),wet);
   outgoingLight=mix(outgoingLight,vec3(1.,.22,.055)*(.6+cloud),band*dusk*.83);
   float sun=length(r-normalize(vec3(1.,.14,-.38)));
   outgoingLight+=dusk*vec3(1.,.68,.31)*(.65*exp(-sun*9.)+1.-smoothstep(.025,.031,sun));
   outgoingLight+=night*band*vec3(.014,.024,.055);
   #include <opaque_fragment>`,
      );
  };
  let street = false;
  function apply() {
    const w = mode.value;
    dusk.value = +(w === "sunset");
    wet.value = +(w === "rain");
    night.value = +(w === "night");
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
      dark ? 0x162642 : r ? 0x96aabc : sunset ? 0xf8c396 : 0xc6d8e7,
      r ? 0.59 : dark ? 0.36 : sunset ? 0.3 : 0.275,
    );
    scene.environmentIntensity = dark ? 0.12 : r ? 0.45 : sunset ? 0.65 : 0.9;
    bounce.intensity = dark ? 0 : r ? 0.19 : sunset ? 0.37 : 0.77;
    if (!dark && !r) {
      ambient.color.set(0xcbd9f3);
      ambient.intensity = sunset ? 0.39 : 0.34;
      scene.environmentIntensity = sunset ? 0.29 : 0.39;
      sun.intensity = sunset ? 3.2 : 3.83;
    }

    rain.visible = !!r;
    beams.intensity = dark ? 0.77 : 0;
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
      if (!hdr) {
        hdr = new HDRLoader().load(
          "./sky.hdr",
          (t) => {
            t.mapping = T.EquirectangularReflectionMapping;
            if (active) {
              scene.environment = t;
              redraw();
            }
          },
          undefined,
          () => {
            hdr = undefined;
          },
        );
      } else if (hdr.image?.data) scene.environment = hdr;
      apply();
    },
    frame(
      cam: T.Camera,
      now: number,
      playing: boolean,
      high: boolean,
      lift: number,
      deck: number,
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
      sun.position
        .copy(sun.target.position)
        .add(
          mode.value === "sunset"
            ? new T.Vector3(2.4, 1.1, -0.8)
            : street
              ? new T.Vector3(-1.42, 3, 1.53)
              : new T.Vector3(-1.6, 2.7, -1.2),
        );
      beams.position.copy(p);
      beams.target.position.copy(p).add(dir);
      rain.position.copy(p);
      rain.position.y -= 0.16;
      rain.visible = !!wet.value && !high;
      if (playing && rain.visible) {
        const d = Math.min(0.1, (now - prev) / 1000) * 0.28;
        for (let i = 1; i < drops.length; i += 6) {
          drops[i] = (drops[i] + 0.45 - d) % 0.45;
          drops[i + 3] = drops[i] + 0.012;
        }
        attribute.needsUpdate = true;
      }
      prev = now;
    },
    stop() {
      active = false;
      scene.remove(bounce, rain, sun.target, beams, beams.target);
      scene.environment = null;
      scene.environmentIntensity = 1;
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
