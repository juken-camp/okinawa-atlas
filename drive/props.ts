import {
  cabinPart,
  compartments,
  hasCabin,
  loadCabins,
  cabinReady,
  type Fleet,
} from "./cabin.ts";
import { glassTrees } from "./window-grove.ts";
import { shadeModel } from "./block-light.ts";
import { reflectedSky, skyOffset, solarRay, lowSun, skyUv } from "./sun";
import { breeze } from "./breeze";
import { reflections } from "./skyline";
import { preparing } from "./drive-assets";
import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { light, night, wet } from "./light";
import { registerLens, registerBlocker } from "./emitters";
import { silhouettes, attachSilhouette } from "./silhouette.ts";
import { localPosition, modelParts, type Part } from "./model-parts.ts";
import { fitWheels } from "./wheels.ts";
import { paintFrame } from "./vehicle-surface.ts";
const models = new Map<string, Promise<Part[]>>();
// A single tinted front surface. The cabin, its seats and driver are in
// the opaque pass. The reflective layer shares the street's sky, building
// field and near trees. No second camera and no copy of the framebuffer.
function windscreen(mesh: Part["mesh"], refresh: () => void, name: Fleet) {
  const material = mesh.material;
  const model = mesh.matrixWorld.clone();
  material.transparent = true;
  material.metalness = 0.08;
  material.color.setHex(0x152428);
  material.roughness = 0.15;
  material.envMapIntensity = 0.77;
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      glassModel: { value: model },
      glassSky: reflectedSky,
      glassTint: light,
      cabinReady,
      skyOffset,
      solarRay,
      lowSun,
      wet,
      middlePost: { value: compartments[name].pillar },
    });
    reflections(s, refresh);
    glassTrees(s);
    s.vertexShader =
      "uniform mat4 glassModel; varying vec3 cabin;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\ncabin=(glassModel*vec4(position,1.)).xyz;",
      );
    s.fragmentShader =
      "uniform sampler2D glassSky; uniform vec3 glassTint; uniform float wet, middlePost; uniform bool cabinReady; varying vec3 cabin;\n" +
      s.fragmentShader
        .replace("#include <common>", "#include <common>\n" + skyUv)
        .replace(
          "#include <opaque_fragment>",
          `
     vec3 viewRay=normalize(vViewPosition);
     vec3 ray=inverseTransformDirection(reflect(-viewRay,normal),viewMatrix);
     vec3 clouds=glassClouds(glassSky,ray,1.);
     float angle=pow(1.-clamp(dot(normal,viewRay),0.,1.),4.);
     float back=smoothstep(middlePost-.026,middlePost+.036,cabin.z);
     float metres=length(vViewPosition)*69.;
     vec3 road=mix(vec3(.081,.079,.075),vec3(.211,.22,.203),smoothstep(-.35,.02,ray.y));
     vec3 horizon=mix(road,clouds,smoothstep(-.055,.108,ray.y));
     float stopAt;
     vec3 view=traceBuildings(vViewPosition,ray,horizon,stopAt);
     if(metres<27. && treeCount>0.){
       vec3 plants=reflectedPlants(-vViewPosition,ray,stopAt,view);
       view=mix(plants,view,smoothstep(18.,27.,metres));
     }
     // Automotive privacy glass transmits less behind the B-pillar.
     // A low tint at the front permits true parallax at the driver's eye.
     float transmission=mix(.49,.151,back)*(1.-angle*.72);
     transmission*=1.-smoothstep(19.,38.,metres);
     diffuseColor.a=cabinReady?1.-transmission:1.;
     float glint=mix(.094,.062,back)+.315*angle;
     outgoingLight+=view*glassTint*glassTint*glint*(1.+wet*.45);
     #include <opaque_fragment>
    `,
        );
  };
}
// Pearl lacquer on the moving/parked fleet. Work in tyre radii, relative
// to the actual axles and bottom edge of the glass. Coordinates stay with
// the car as the origin, steering or camera changes.
function lacquer(part: Part, parts: Part[], refresh: () => void) {
  const mat = part.mesh.material;
  const { model, axles, grip } = paintFrame(part, parts);
  mat.envMapIntensity = 0.89;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      coatModel: { value: model },
      coatAxles: { value: axles },
      coatGrip: { value: grip },
      coatTint: light,
      wet,
    });
    reflections(s, refresh);
    const fields = "varying vec3 enamel; varying vec4 pressing;\n";
    s.vertexShader =
      "uniform mat4 coatModel;\n" +
      fields +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        `
    #include <begin_vertex>
    enamel=(coatModel*vec4(position,1.)).xyz;
    vec3 lift=vec3(coatModel[0].y,coatModel[1].y,coatModel[2].y);
    #ifdef USE_INSTANCING
      lift=mat3(instanceMatrix)*lift;
    #endif
    pressing=vec4(normalize(mat3(modelViewMatrix)*lift),abs(normalize(mat3(coatModel)*normal).x));
   `,
      );
    s.fragmentShader =
      fields +
      `
    uniform vec3 coatTint,coatAxles,coatGrip;
    uniform float wet;
    float roadFilm(vec2 p){
      vec2 q=floor(p);
      vec2 f=fract(p);
      f=f*f*(3.-2.*f);
      vec4 h=fract(dot(q,vec2(.137,.097))+vec4(0.,.137,.097,.234));
      h*=h+31.7;
      h=fract(h*h);
      return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y);
    }
   ` +
      s.fragmentShader
        .replace(
          "#include <roughnessmap_fragment>",
          `
    #include <roughnessmap_fragment>
    float y=enamel.y;
    vec2 dz=enamel.z-coatAxles.xy;
    float wheel=abs(dz.x)<abs(dz.y)?dz.x:dz.y;
    float reach=length(vec2(wheel,y-1.));
    float arch=1.-smoothstep(1.08,1.54,reach);
    float wake=(1.-smoothstep(1.04,2.68,wheel))*smoothstep(.49,1.15,wheel);
    wake*=1.-smoothstep(.72,1.71,y+.21*wheel);
    float sill=1.-smoothstep(.65,1.52,y);
    vec2 panel=vec2(enamel.z+.85*enamel.x,enamel.y);
    vec2 footprint=fwidth(panel);
    float scale=max(footprint.x*.56,footprint.y);
    float grain=mix(roadFilm(panel*vec2(4.6,8.)),.5,smoothstep(.045,.17,scale));
    float fleck=mix(roadFilm(panel*vec2(24.,48.)),.5,smoothstep(.008,.032,scale));
    float dust=(.112*sill+.062*arch+.068*wake)*(.48+.6*grain+.41*fleck);
    dust*=1.-.52*wet;
    roughnessFactor=clamp(roughnessFactor+1.12*dust-.047*wet,.13,.54);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.31,.246,.192),dust);
   `,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
    #include <normal_fragment_maps>
    // A pressed shoulder below the window and a returned sill. Bend
    // the reflection of the actual sky and walls, letting it open out
    // at glancing angles. Fade subpixel folds instead of drawing stripes.
    float crease=y-coatAxles.z+.47-.023*enamel.z;
    float ridge=smoothstep(-.085,.027,crease)-smoothstep(.027,.28,crease);
    float tuck=smoothstep(-.37,-.085,crease)-smoothstep(-.085,.027,crease);
    float fold=.074*ridge-.033*tuck-.132*(1.-smoothstep(.65,1.14,y));
    float side=smoothstep(.69,.95,pressing.w)*(1.-smoothstep(.065,.23,scale));
    vec2 offset=abs(enamel.z-coatGrip.xy);
    vec2 cup=vec2(max(0.,min(offset.x,offset.y)-.074)*7.8,(y-coatGrip.z+.018)*8.3);
    float recess=1.-smoothstep(.21,1.36,dot(cup,cup));
    fold+=.008*(grain-.5)-.31*cup.y*recess;
    normal=normalize(normal+pressing.xyz*fold*side);
   `,
        )
        .replace(
          "#include <opaque_fragment>",
          `
    vec3 incident=normalize(vViewPosition);
    vec3 bounced=inverseTransformDirection(reflect(-incident,normal),viewMatrix);
    float glancing=pow(1.-clamp(dot(normal,incident),0.,1.),5.);
    // A lacquer lobe covers more than a single ray. Its angular support
    // grows on a folded panel and its footprint grows towards distant
    // walls. Retain nearby reflections but avoid a sharp cut where the
    // centre ray first misses a wall at the skyline.
    float cone=2.*roughnessFactor*roughnessFactor+.5*min(.14,length(fwidth(bounced)));
    float sky=smoothstep(-.085-.7*cone,.105+1.2*cone,bounced.y);
    vec3 horizon=mix(vec3(.088,.082,.073),vec3(.66,.82,.97),sky);
    float wallDistance;
    vec3 reflected=traceBuildings(vViewPosition,bounced,horizon,wallDistance);
    float footprintM=cone*min(65.,wallDistance);
    float clarity=mix(.42,1.,smoothstep(.0,.21,bounced.y))/(1.+1.4*footprintM);
    vec3 mirrored=mix(horizon,reflected,clarity);
    float coatWeight=(.04+glancing*.49)*(1.-clamp(dust*5.,0.,.86))*(1.-.42*wet);
    outgoingLight=mix(outgoingLight,mirrored*coatTint*coatTint,coatWeight);
    outgoingLight*=1.-.39*recess*side;
    #include <opaque_fragment>
   `,
        );
  };
}

function load(name: string, refresh: () => void) {
  if (!models.has(name))
    models.set(
      name,
      Promise.all([
        new GLTFLoader().loadAsync("./" + name + ".glb"),
        silhouettes(),
      ]).then(([{ scene }, levels]) => {
        const parts = modelParts(scene);
        for (const part of parts) {
          const { mesh } = part;
          const threshold = name.endsWith("tree")
            ? 48
            : part.hub
              ? 16
              : mesh.material.name === "Paint"
                ? 56
                : 30;
          part.lod = attachSilhouette(mesh.geometry, levels, threshold);
          if (mesh.material.name === "Paint") lacquer(part, parts, refresh);
          if (mesh.material.name === "Smoked glass" && hasCabin(name))
            windscreen(mesh, refresh, name);
        }
        if (hasCabin(name)) fitWheels(parts, name, wet);
        for (const { mesh } of parts)
          if (!mesh.material.name.endsWith("leaves")) shadeModel(mesh.material);
        return parts;
      }),
    );
  return models.get(name)!;
}
export function props(
  group: T.Group,
  name: string,
  refresh: () => void,
  parked = false,
) {
  const unlit: T.Material[] = [];
  const parts: {
    inst: T.InstancedMesh<T.BufferGeometry, T.MeshStandardMaterial>;
    base: T.Matrix4;
    hub?: T.Vector3;
    steering?: boolean;
  }[] = [];
  let alive = true;
  function add({ mesh, base, hub, steering, lod }: Part) {
    const inst = new T.InstancedMesh(
      mesh.geometry,
      mesh.material,
      steering ? 24 : 12,
    );
    const lightName = inst.material.name;
    if (!parts.length && (name.endsWith("tree") || hasCabin(name)))
      registerBlocker(inst, 1, base);
    if (parked && (lightName === "Headlight" || lightName === "Tail")) {
      // The GLB cache is shared with cars on the move.
      inst.material = inst.material.clone();
      inst.material.emissiveIntensity = 0;
      unlit.push(inst.material);
    } else if (!parked) registerLens(inst, base, lightName);
    if (name.endsWith("tree") && inst.material.name.endsWith("leaves"))
      breeze(inst, "leaf", true);
    if (lightName === "Smoked glass") inst.renderOrder = 14;
    inst.frustumCulled = false;
    inst.castShadow = true;
    inst.receiveShadow = true;
    lod?.(inst);
    inst.count = 0;
    parts.push({ inst, base, hub, steering });
    group.add(inst);
  }
  // A late optional interior must neither hold up the street nor leave
  // moving vehicles drawn by the emergency box model. Parked groups rebuild
  // on refresh; traffic repopulates on the next frame, even when paused.
  const cabin = hasCabin(name) ? loadCabins() : undefined;
  preparing(load(name, refresh))
    .then((rows) => {
      if (!alive) return;
      rows.forEach(add);
      const glass = rows.find(
        (row) => row.mesh.material.name === "Smoked glass",
      );
      if (glass && hasCabin(name)) {
        void cabin?.then((data) => {
          if (!alive || !data) return;
          add(cabinPart(name, glass, parked, data));
          refresh();
        });
      }
      refresh();
    })
    .catch(() => models.delete(name));
  const transform = new T.Object3D(),
    m = new T.Matrix4(),
    spin = new T.Matrix4(),
    shift = new T.Matrix4(),
    turn = new T.Matrix4(),
    reverse = new T.Matrix4().makeRotationY(Math.PI),
    tint = new T.Color();
  return {
    clear() {
      for (const { inst } of parts) {
        inst.count = 0;
        inst.instanceMatrix.needsUpdate = true;
        if (!parked && inst.material.name === "Tail") {
          inst.material.emissive.setHex(0xe23122);
          inst.material.emissiveIntensity =
            0.055 + (1.41 - 0.055) * night.value;
        }
        if (!parked && inst.material.name === "Headlight") {
          inst.material.emissive.setHex(0xddeeff);
          inst.material.emissiveIntensity = 0.09 + (1.8 - 0.09) * night.value;
        }
        if (inst.material.name === "LED panel") {
          inst.material.emissive.setHex(0xffedca);
          inst.material.emissiveIntensity = 0.09 + (2.8 - 0.09) * night.value;
        }
      }
    },
    place(
      x: number,
      y: number,
      z: number,
      h: number,
      yaw: number,
      pitch = 0,
      paint = 0xffffff,
      distance = 0,
      wheelAngle = 0,
      roll = 0,
    ) {
      if (
        !parts.length ||
        parts[0].inst.count >= parts[0].inst.instanceMatrix.count
      )
        return false;
      localPosition(parts, transform.position, x, y, z);
      transform.rotation.set(pitch, yaw, roll, "YXZ");
      transform.scale.setScalar(h / 69);
      transform.updateMatrix();
      const seed = Math.sin(x * 179 + z * 117);
      if (name.endsWith("tree")) {
        // Scanned trunks include a flat pale capture patch at their feet.
        // Sink the bottom 1.65% and retain the same crown altitude. This is
        // independent of the viewing direction and of near/far LOD changes.
        const root = (h * 0.0165) / 69;
        transform.position.y -= root;
        transform.scale.y += root;
        transform.scale.x *= 1 + 0.115 * seed;
        transform.scale.z *= 1 - 0.085 * seed;
        transform.updateMatrix();
      }
      for (const { inst, base, hub, steering } of parts) {
        if (inst.material.name === "Paint") {
          inst.setColorAt(inst.count, tint.setHex(paint));
          inst.instanceColor!.needsUpdate = true;
        }
        if (inst.material.name === "Upholstery") {
          inst.setColorAt(
            inst.count,
            tint.setRGB(
              parked ? 0 : T.MathUtils.clamp(wheelAngle * 1.63, -0.55, 0.55),
              0,
              0,
            ),
          );
          inst.instanceColor!.needsUpdate = true;
        }
        m.copy(transform.matrix);
        if (hub) {
          // Negative Z is forward. hub.y is the rolling radius in normalized model space.
          spin.makeRotationX(-distance / (h * hub.y));
          if (steering) {
            turn.makeRotationY(wheelAngle);
            for (const side of [-1, 1]) {
              m.copy(transform.matrix)
                .multiply(shift.makeTranslation(side * hub.x, hub.y, hub.z))
                .multiply(turn)
                .multiply(spin);
              if (side < 0) m.multiply(reverse);
              m.multiply(shift.makeTranslation(-hub.x, -hub.y, -hub.z));
              inst.setMatrixAt(inst.count++, m.multiply(base));
            }
            continue;
          }
          m.multiply(shift.makeTranslation(hub.x, hub.y, hub.z))
            .multiply(spin)
            .multiply(shift.makeTranslation(-hub.x, -hub.y, -hub.z));
        }
        inst.setMatrixAt(inst.count++, m.multiply(base));
      }
      return true;
    },
    dispose() {
      alive = false;
      for (const { inst } of parts) inst.dispose();
      for (const lens of unlit) lens.dispose();
    },
  };
}
