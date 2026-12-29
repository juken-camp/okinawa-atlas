// Optional diagnostic only. Read the instance and pose that were actually
// submitted, without disabling actors or modifying the scene or camera.
export function installMovingShapes() {
  if (window === parent) return;
  window.walkerShapes = (scene) => {
    const frames = [];
    scene.traverseVisible((o) => {
      const attrs = o.geometry?.morphAttributes?.position;
      if (!o.isInstancedMesh || !o.count || !attrs?.length || !o.morphTexture)
        return;
      const matrix = o.matrixWorld.clone();
      const pose = { morphTargetInfluences: new Array(attrs.length) };
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, matrix);
        matrix.premultiply(o.matrixWorld);
        o.getMorphAt(i, pose);
        frames.push({
          nodes: o.geometry.attributes.position.count,
          faces: o.geometry.index?.count,
          transform: matrix.toArray(),
          blend: pose.morphTargetInfluences.slice(),
        });
      }
    });
    return frames;
  };
}
