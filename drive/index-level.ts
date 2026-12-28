import type { InstancedMesh } from "three";

// Both index ranges refer to the same vertices. UVs, colours, pivots, skin
// deformation and morph rows stay in sync between passes. Some meshes share
// their geometry with a parked instance. Only change drawRange for the draw.
export function indexLevel(
  inst: InstancedMesh,
  full: number,
  proxy: number,
  limit: number,
) {
  const g = inst.geometry;
  const detailed = () => g.setDrawRange(0, full);
  const simplified = () => g.setDrawRange(full, proxy);
  detailed();
  inst.userData.castRange = true;
  let distant = false;
  if (limit > 0) {
    inst.userData.projectedSize = (pixels: number) => {
      // Avoid changing level back and forth at the threshold.
      distant = pixels < limit * (distant ? 1.09 : 0.91);
    };
    inst.onBeforeRender = () => {
      if (distant) simplified();
    };
    inst.onAfterRender = detailed;
  }
  inst.onBeforeShadow = simplified;
  inst.onAfterShadow = detailed;
}
