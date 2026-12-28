import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
type V = [number, number, number];
export async function produce(
  load: (url: string) => Promise<T.Texture>,
  root: T.Group,
) {
  const loader = new GLTFLoader();
  const items = await Promise.all(
    ["food_lime_01", "food_apple_01", "food_lychee_01", "wicker_basket_01"].map(
      async (name) => {
        const path = "./kokusai/" + name;
        const [model, map] = await Promise.all([
          loader.loadAsync(path + ".glb"),
          load(path + ".webp"),
        ]);
        map.flipY = false;
        const mesh = model.scene.getObjectByProperty("isMesh", true) as T.Mesh;
        const material = new T.MeshStandardMaterial({
          map,
          roughness: name.startsWith("wicker") ? 0.91 : 0.57,
        });
        const inst = new T.InstancedMesh(mesh.geometry, material, 384);
        mesh.material instanceof T.Material && mesh.material.dispose();
        inst.count = 0;
        inst.frustumCulled = false;
        inst.castShadow = inst.receiveShadow = true;
        root.add(inst);
        return { inst, positions: [] as T.Matrix4[] };
      },
    ),
  );
  function add(type: number, p: V, a: number, r: number) {
    items[type].positions.push(
      new T.Matrix4()
        .makeRotationY(a)
        .scale(new T.Vector3(r, r, r))
        .setPosition(...p),
    );
  }
  function arrange(
    at: (x: number, y: number, z: number) => V,
    angle: number,
    x: number,
    width: number,
    depth: number,
  ) {
    const count = Math.max(1, Math.min(4, Math.floor(width / 0.41)));
    for (let b = 0; b < count; b++) {
      const center = x + (b - (count - 1) * 0.5) * 0.415;
      add(3, at(center, 1.023, depth * 0.57), angle, 1);
      const kind = b % 3,
        r = [1.14, 0.83, 1.58][kind];
      const base = 1.085;
      for (let j = 0; j < 3; j++)
        for (let i = 0; i < 4; i++) {
          add(
            kind,
            at(
              center + (i - 1.5) * 0.074,
              base + 0.006 * Math.cos(i + j),
              depth * 0.57 + (j - 1) * 0.069,
            ),
            angle + i * 41 + j * 11,
            r,
          );
        }
      for (let j = 0; j < 2; j++)
        for (let i = 0; i < 3; i++) {
          add(
            kind,
            at(
              center + (i - 1) * 0.074,
              base + 0.06,
              depth * 0.57 + (j - 0.5) * 0.069,
            ),
            angle + i * 4 - j * 3,
            r,
          );
        }
    }
  }
  function frame(s: number, x?: number) {
    for (const { inst, positions } of items) {
      inst.count = 0;
      for (const m of positions)
        if (
          Math.abs(m.elements[14] + s) < 41 &&
          (x === undefined || Math.abs(m.elements[12] - x) < 41) &&
          inst.count < inst.instanceMatrix.count
        )
          inst.setMatrixAt(inst.count++, m);
      inst.instanceMatrix.needsUpdate = true;
    }
  }
  return {
    reset: () => items.forEach((item) => (item.positions.length = 0)),
    arrange,
    frame,
    count: () => items.reduce((n, b) => n + b.inst.count, 0),
  };
}
