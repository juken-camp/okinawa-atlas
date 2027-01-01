import {
  InstancedMesh,
  Vector3,
  Matrix4,
  Box3,
  type BufferGeometry,
  type Object3D,
} from "three";

// The player draws at most twelve mapped lamp instances per batch.
// A stable auto-walk can reserve all mapped locations, but free roam
// must never collide with a missing model or the thirteenth post.
export function lampWalls(scene: Object3D, g?: BufferGeometry) {
  const walls: number[] | undefined = g?.userData.poleWalls;
  const lights: number[] | undefined = g?.userData.lampSites;
  if (!walls || !lights?.length) return walls;
  const result = walls.slice();
  const matrix = new Matrix4(),
    p = new Vector3(),
    box = new Box3();
  scene.traverseVisible((o) => {
    // Only match the metal support of the existing road-lamp GLB.
    if (
      !(o instanceof InstancedMesh) ||
      !o.count ||
      Array.isArray(o.material) ||
      !o.material.visible ||
      o.material.name !== "Zinc"
    )
      return;
    const pos = o.geometry.attributes.position;
    if (!pos?.count) return;
    // Read the centre of the foot, not the centre of the long arm.
    // Works with the asset's quantisation matrix and a local parent.
    box.makeEmpty();
    for (let j = 0; j < pos.count; j++)
      box.expandByPoint(p.fromBufferAttribute(pos, j));
    const low = box.min.y + 0.03 * (box.max.y - box.min.y);
    box.makeEmpty();
    for (let j = 0; j < pos.count; j++)
      if (pos.getY(j) <= low) box.expandByPoint(p.fromBufferAttribute(pos, j));
    for (let j = 0; j < o.count; j++) {
      o.getMatrixAt(j, matrix);
      box.getCenter(p).applyMatrix4(matrix).applyMatrix4(o.matrixWorld);
      for (let k = 0; k < lights.length; k += 2) {
        const x = lights[k],
          z = lights[k + 1];
        if ((x - p.x) ** 2 + (z - p.z) ** 2 > (0.08 / 69) ** 2) continue;
        result.push(x, z, x, z);
        break;
      }
    }
  });
  return result;
}
