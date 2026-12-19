import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { night } from "./light";
type Part = {
  mesh: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;
  base: T.Matrix4;
};
const models = new Map<string, Promise<Part[]>>();
function load(name: string) {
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
          if (child instanceof T.Mesh)
            parts.push({
              mesh: child,
              base: normalized.clone().multiply(child.matrixWorld),
            });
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
  }[] = [];
  let alive = true;
  load(name)
    .then((rows) => {
      if (!alive) return;
      for (const { mesh, base } of rows) {
        const inst = new T.InstancedMesh(mesh.geometry, mesh.material, 12);
        inst.frustumCulled = false;
        inst.castShadow = true;
        inst.count = 0;
        parts.push({ inst, base });
        group.add(inst);
      }
      refresh();
    })
    .catch(() => models.delete(name));
  const transform = new T.Object3D(),
    m = new T.Matrix4();
  return {
    clear() {
      for (const { inst } of parts) {
        inst.count = 0;
        inst.instanceMatrix.needsUpdate = true;
        if (name === "lamp" && inst.material.name.includes("bulb"))
          inst.material.emissive.setScalar(night.value ? 2 : 0.2);
      }
    },
    place(x: number, y: number, z: number, h: number, yaw: number) {
      if (!parts.length || parts[0].inst.count >= 12) return false;
      transform.position.set(x, y, z);
      transform.rotation.y = yaw;
      transform.scale.setScalar(h / 69);
      transform.updateMatrix();
      for (const { inst, base } of parts)
        inst.setMatrixAt(
          inst.count++,
          m.multiplyMatrices(transform.matrix, base),
        );
      return true;
    },
    dispose() {
      alive = false;
      for (const { inst } of parts) inst.dispose();
    },
  };
}
