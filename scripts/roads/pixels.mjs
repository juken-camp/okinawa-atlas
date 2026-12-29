// Ray/triangle distances through fixed CSS pixels in the actual view.
// Keep the result as candidates. Alpha tests and shader discards are
// evaluated by the GPU, not by this position-only diagnostic.
export function installRays(target = window) {
  if (typeof window !== "undefined" && window === parent) return;
  const { innerWidth, innerHeight } = target;
  target.roadDistances = (scene, camera, pixels) => {
    const targets = [];
    scene.traverseVisible((m) => {
      const a = m.geometry?.attributes;
      if (!a?.position || !m.isMesh || m.isInstancedMesh) return;
      const kind = a.carriage
        ? "branch"
        : a.roadWidth
          ? "road"
          : m.userData.leg === camera.userData.road.at
            ? "soil"
            : m.name?.startsWith("road-")
              ? m.name
              : undefined;
      if (kind) targets.push([kind, m]);
    });
    return pixels.map(([x, y]) => {
      const p = camera.position;
      const d = p
        .clone()
        .set(
          (2 * (x + 0.5)) / innerWidth - 1,
          1 - (2 * (y + 0.5)) / innerHeight,
          0.3,
        )
        .unproject(camera)
        .sub(p)
        .normalize();
      const a = p.clone(),
        b = p.clone(),
        c = p.clone(),
        edge = p.clone(),
        h = p.clone(),
        s = p.clone(),
        q = p.clone();
      const hits = [];
      for (const [kind, m] of targets) {
        const { position: v } = m.geometry.attributes;
        const ix = m.geometry.index;
        const point = (k, o) =>
          o
            .fromBufferAttribute(v, ix ? ix.getX(k) : k)
            .applyMatrix4(m.matrixWorld);
        const n = ix ? ix.count : v.count;
        for (let i = 0; i < n; i += 3) {
          point(i, a);
          point(i + 1, b).sub(a);
          point(i + 2, c).sub(a);
          h.crossVectors(d, c);
          const det = b.dot(h);
          if (Math.abs(det) < 1e-12) continue;
          s.subVectors(p, a);
          const u = s.dot(h) / det;
          if (u < 0 || u > 1) continue;
          q.crossVectors(s, b);
          const z = d.dot(q) / det;
          if (z < 0 || u + z > 1) continue;
          const distance = c.dot(q) / det;
          if (distance <= 0) continue;
          const world = edge.copy(d).multiplyScalar(distance).add(p);
          hits.push({
            kind,
            i,
            d: +(distance * 69).toFixed(3),
            world: world.toArray().map((v) => +(v * 69).toFixed(3)),
            back: det < 0,
            order: m.renderOrder,
            transparent: m.material.transparent,
            depth: m.material.depthWrite,
          });
        }
      }
      return { x, y, hits: hits.sort((a, b) => a.d - b.d) };
    });
  };
}
