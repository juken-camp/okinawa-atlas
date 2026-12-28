import { shadeModel } from "./block-light.ts";
import { skyOffset, skyUv } from "./sun";
import { breeze } from "./breeze";
import { reflections } from "./skyline";
import { preparing, streetImage } from "./drive-assets";
import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { light, night, wet } from "./light";
import { registerLens } from "./emitters";
import { silhouettes, attachSilhouette } from "./silhouette.ts";
import { modelParts, type Part } from "./model-parts.ts";
const models = new Map<string, Promise<Part[]>>();
// Use the same sky texture as the dome. Only the glass fragments sample it.
// Model-space metres keep the simulated cabin aligned with each Blender mesh
// even after gltfpack quantisation and instancing.
function windscreen(
  mesh: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>,
  refresh: () => void,
) {
  const material = mesh.material;
  const sky = streetImage("trip-sky.webp", "#87d9fc", refresh);
  const model = mesh.matrixWorld.clone();
  material.roughness = 0.1;
  material.envMapIntensity = 1.15;
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      glassModel: { value: model },
      glassSky: { value: sky },
      glassTint: light,
      skyOffset,
      wet,
    });
    reflections(s, refresh);
    s.vertexShader =
      "uniform mat4 glassModel; varying vec3 cabin;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\ncabin=(glassModel*vec4(position,1.)).xyz;",
      );
    s.fragmentShader =
      "uniform sampler2D glassSky; uniform vec3 glassTint; uniform float wet; varying vec3 cabin;\n" +
      s.fragmentShader
        .replace("#include <common>", "#include <common>\n" + skyUv)
        .replace(
          "#include <opaque_fragment>",
          `
     vec3 viewRay=normalize(vViewPosition);
     vec3 ray=inverseTransformDirection(reflect(-viewRay,normal),viewMatrix);
     vec2 skyUV=domeUV(ray);
     vec3 clouds=textureLod(glassSky,skyUV,1.).rgb;
     float angle=pow(1.-clamp(dot(normal,viewRay),0.,1.),4.);
     float cabH=smoothstep(.86,1.77,cabin.y);
     float head=1.-smoothstep(.008,.059,max(abs(abs(cabin.x)-.34)-.096,abs(cabin.y-1.29)-.081));
     float seat=1.-smoothstep(.008,.066,max(abs(abs(cabin.x)-.34)-.199,cabin.y-1.138));
     float dash=1.-smoothstep(1.024,1.08,cabin.y-.042*cabin.x);
     float shade=1.-smoothstep(.005,.04,max(abs(cabin.x)-.12,abs(cabin.y-1.53)-.037));
     float mask=1.-max(max(.33*head,.38*seat),max(.65*shade,.47*dash))*smoothstep(.48,.95,-cabin.z);
     float glint=mix(.11,.30,cabH)+.19*angle;
     clouds=mix(clouds,vec3(.31,.45,.56),.37);
     clouds+=vec3(.07,.093,.11)*(1.-smoothstep(.015,.086,abs(cabin.y-1.395+.29*cabin.x)));
     outgoingLight*=mask;
     outgoingLight+=cityReflection(vViewPosition,ray,mix(vec3(.056,.09,.12),clouds,smoothstep(-.08,.26,ray.y)))*
       glassTint*glassTint*glint*(1.-.65*wet)*(.77+.23*mask);
     #include <opaque_fragment>
    `,
        );
  };
}
// Pearl lacquer on the moving/parked fleet. PMREM handles the wide
// reflection, use the same local skyline as the windows for the narrow
// grazing lobe. The sill retains pale dirt; rain darkens the residue.
function lacquer(mesh: Part["mesh"], refresh: () => void) {
  const mat = mesh.material;
  const model = mesh.matrixWorld.clone();
  mat.envMapIntensity = 0.89;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      coatModel: { value: model },
      coatTint: light,
      wet,
    });
    reflections(s, refresh);
    s.vertexShader =
      "uniform mat4 coatModel; varying vec3 enamel;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nenamel=(coatModel*vec4(position,1.)).xyz;",
      );
    s.fragmentShader =
      "uniform vec3 coatTint; uniform float wet; varying vec3 enamel;\n" +
      s.fragmentShader
        .replace(
          "#include <roughnessmap_fragment>",
          `
    #include <roughnessmap_fragment>
    float fleck=.5+.5*sin(dot(enamel.xz,vec2(19.,8.9))+.65*sin(enamel.z*31.));
    float dust=(1.-smoothstep(.24,.61+fleck*.056,enamel.y))*(.061+.032*fleck);
    roughnessFactor=clamp(roughnessFactor+.87*dust-.066*wet,.1,.58);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.37,.32,.28),dust*(1.-.6*wet));
   `,
        )
        .replace(
          "#include <opaque_fragment>",
          `
    vec3 incident=normalize(vViewPosition);
    vec3 bounced=inverseTransformDirection(reflect(-incident,normal),viewMatrix);
    float glancing=pow(1.-clamp(dot(normal,incident),0.,1.),4.);
    vec3 horizon=mix(vec3(.088,.082,.073),vec3(.66,.82,.97),smoothstep(-.12,.12,bounced.y));
    vec3 mirrored=cityReflection(vViewPosition,bounced,horizon);
    outgoingLight+=mirrored*coatTint*coatTint*(.026+glancing*.28)*(1.-dust*4.)*(1.-.57*wet);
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
          if (mesh.material.name === "Paint") lacquer(mesh, refresh);
          if (mesh.material.name === "Smoked glass") windscreen(mesh, refresh);
        }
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
  preparing(load(name, refresh))
    .then((rows) => {
      if (!alive) return;
      for (const { mesh, base, hub, steering, lod } of rows) {
        const inst = new T.InstancedMesh(
          mesh.geometry,
          mesh.material,
          steering ? 24 : 12,
        );
        const lightName = inst.material.name;
        if (parked && (lightName === "Headlight" || lightName === "Tail")) {
          // The GLB cache is shared with cars on the move.
          inst.material = inst.material.clone();
          inst.material.emissiveIntensity = 0;
          unlit.push(inst.material);
        } else if (!parked) registerLens(inst, base, lightName);
        if (name.endsWith("tree") && inst.material.name.endsWith("leaves"))
          breeze(inst, "leaf");
        lod?.(inst);
        inst.frustumCulled = false;
        inst.castShadow = true;
        inst.receiveShadow = true;
        inst.count = 0;
        parts.push({ inst, base, hub, steering });
        group.add(inst);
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
          inst.material.emissiveIntensity = night.value ? 1.41 : 0.055;
        }
        if (!parked && inst.material.name === "Headlight") {
          inst.material.emissive.setHex(0xddeeff);
          inst.material.emissiveIntensity = night.value ? 1.8 : 0.09;
        }
        if (inst.material.name === "LED panel") {
          inst.material.emissive.setHex(0xffedca);
          inst.material.emissiveIntensity = night.value ? 2.8 : 0.09;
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
    ) {
      if (
        !parts.length ||
        parts[0].inst.count >= parts[0].inst.instanceMatrix.count
      )
        return false;
      transform.position.set(x, y, z);
      transform.rotation.set(pitch, yaw, 0, "YXZ");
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
