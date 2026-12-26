import { reflections } from "./skyline";
import { preparing, streetImage } from "./drive-assets";
import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { light, night, wet } from "./light";
type Part = {
  mesh: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;
  base: T.Matrix4;
  hub?: T.Vector3;
};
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
      s.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
     vec3 viewRay=normalize(vViewPosition);
     vec3 ray=inverseTransformDirection(reflect(-viewRay,normal),viewMatrix);
     vec2 skyUV=equirectUv(ray)*vec2(4.,3.4)+vec2(.3,-1.7);
     vec3 clouds=texture2D(glassSky,skyUV).rgb;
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
function load(name: string, refresh: () => void) {
  if (!models.has(name))
    models.set(
      name,
      new GLTFLoader().loadAsync("./" + name + ".glb").then(({ scene }) => {
        scene.updateMatrixWorld(true);
        const bounds = new T.Box3().setFromObject(scene),
          h = bounds.max.y - bounds.min.y;
        const normalized = new T.Matrix4()
          .makeScale(1 / h, 1 / h, 1 / h)
          .multiply(new T.Matrix4().makeTranslation(0, -bounds.min.y, 0));
        const parts: Part[] = [];
        scene.traverse((child) => {
          if (child instanceof T.Mesh) {
            // gltfpack can insert a quantisation node between mesh and pivot.
            let hub: T.Vector3 | undefined;
            child.traverseAncestors((a) => {
              if (a.name.startsWith("Axle"))
                hub = new T.Vector3()
                  .setFromMatrixPosition(a.matrixWorld)
                  .applyMatrix4(normalized);
            });
            if (child.material.name === "Smoked glass") {
              windscreen(child, refresh);
            }
            parts.push({
              hub,
              mesh: child,
              base: normalized.clone().multiply(child.matrixWorld),
            });
          }
        });
        return parts;
      }),
    );
  return models.get(name)!;
}
export function props(group: T.Group, name: string, refresh: () => void) {
  const parts: {
    inst: T.InstancedMesh<T.BufferGeometry, T.MeshStandardMaterial>;
    base: T.Matrix4;
    hub?: T.Vector3;
  }[] = [];
  let alive = true;
  preparing(load(name, refresh))
    .then((rows) => {
      if (!alive) return;
      for (const { mesh, base, hub } of rows) {
        const inst = new T.InstancedMesh(mesh.geometry, mesh.material, 12);
        inst.frustumCulled = false;
        inst.castShadow = true;
        inst.receiveShadow = true;
        inst.count = 0;
        parts.push({ inst, base, hub });
        group.add(inst);
      }
      refresh();
    })
    .catch(() => models.delete(name));
  const transform = new T.Object3D(),
    m = new T.Matrix4(),
    spin = new T.Matrix4(),
    shift = new T.Matrix4();
  return {
    clear() {
      for (const { inst } of parts) {
        inst.count = 0;
        inst.instanceMatrix.needsUpdate = true;
        if (inst.material.name === "Headlight") {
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
    ) {
      if (!parts.length || parts[0].inst.count >= 12) return false;
      transform.position.set(x, y, z);
      transform.rotation.set(pitch, yaw, 0, "YXZ");
      transform.scale.setScalar(h / 69);
      transform.updateMatrix();
      const seed = Math.sin(x * 179 + z * 117);
      if (name.endsWith("tree")) {
        transform.scale.x *= 1 + 0.115 * seed;
        transform.scale.z *= 1 - 0.085 * seed;
        transform.updateMatrix();
      }
      for (const { inst, base, hub } of parts) {
        if (name.endsWith("tree") && inst.material.name.endsWith("leaves")) {
          inst.setColorAt(
            inst.count,
            new T.Color(
              0.78 + 0.13 * seed,
              0.86 + 0.12 * seed,
              0.68 - 0.09 * seed,
            ),
          );
          inst.instanceColor!.needsUpdate = true;
        }
        if (inst.material.name === "Paint") {
          inst.setColorAt(inst.count, new T.Color(paint));
          inst.instanceColor!.needsUpdate = true;
        }
        m.copy(transform.matrix);
        if (hub) {
          // Negative Z is forward. hub.y is the rolling radius in normalized model space.
          spin.makeRotationX(-distance / (h * hub.y));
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
    },
  };
}
