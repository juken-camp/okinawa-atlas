import * as T from "three";
export type Part = {
  mesh: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;
  base: T.Matrix4;
  hub?: T.Vector3;
  steering?: boolean;
  lod?: (mesh: T.InstancedMesh) => void;
};
// One map unit is 69 m. Around Ishigaki, storing absolute instance
// translations as floats moves the window trim and wheel rims by cm.
// Keep the large translation on the object, where Three subtracts the
// camera in double precision. All parts of a batch share its first cell.
export function localPosition(
  parts: readonly { inst: T.InstancedMesh }[],
  position: T.Vector3,
  x: number,
  y: number,
  z: number,
) {
  const first = parts[0].inst;
  const origin = first.position;
  if (!first.count) {
    origin.set(Math.round(x), 0, Math.round(z));
    for (let i = 1; i < parts.length; ++i) parts[i].inst.position.copy(origin);
  }
  position.set(x - origin.x, y, z - origin.z);
}

// gltfpack batches both wheels by material. Retain one indexed half and
// mirror its placement via a half-turn, avoiding extra draw calls. The hub
// pivot is shared by the tyre and its thin outboard rim, not the rim centre.
function splitAxle(parts: Part[]) {
  const front = parts.filter((p) => p.hub && p.hub.z < 0);
  const tyre = front.find((p) => p.mesh.material.name === "Tyre");
  if (!tyre || !front.every((p) => p.mesh.geometry.index)) return;
  const v = new T.Vector3();
  let left = Infinity,
    right = -Infinity;
  const split = front.map((p) => {
    const geom = p.mesh.geometry,
      src = geom.index!,
      positive: number[] = [];
    const axis = (i: number) =>
      v
        .fromBufferAttribute(geom.getAttribute("position"), i)
        .applyMatrix4(p.base).x;
    for (let i = 0; i < src.count; i += 3) {
      const a = src.getX(i),
        b = src.getX(i + 1),
        c = src.getX(i + 2);
      if (axis(a) <= 0) continue;
      positive.push(a, b, c);
      if (p === tyre)
        for (const j of [a, b, c]) {
          const x = axis(j);
          left = Math.min(x, left);
          right = Math.max(x, right);
        }
    }
    return { p, positive };
  });
  if (
    !(right > left && left > 0.1) ||
    split.some((row) => !row.positive.length)
  )
    return;
  for (const { p, positive } of split) {
    const half = p.mesh.geometry.clone();
    half.setIndex(positive);
    p.mesh.geometry = half;
    p.hub!.x = (left + right) / 2;
    p.steering = true;
  }
}
export function modelParts(scene: T.Group) {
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
      parts.push({
        hub,
        mesh: child,
        base: normalized.clone().multiply(child.matrixWorld),
      });
    }
  });
  splitAxle(parts);
  return parts;
}
