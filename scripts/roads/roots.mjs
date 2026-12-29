// Inspect only the billboard tree batch. Invert its three board sizes and
// planting depths, then read the actual terrain triangle at each root.
// This is a visual diagnostic. Neither plants nor tiles are mutated.
export function installRoots() {
  if (window === parent) return;
  window.inspectRoadRoots = (scene, camera) => {
    const { at, length, t } = camera.userData.road;
    const end = Number(t > 0.5),
      p = at(end);
    const d = p
      .clone()
      .sub(at(end + ((end ? -1 : 1) * 4) / length))
      .normalize();
    const forests = [],
      surfaces = [];
    scene.traverseVisible((m) => {
      if (m.userData.leg === at && m.geometry?.parameters?.widthSegments)
        surfaces.push(m);
      const tex = m.material?.map?.image?.src;
      if (typeof tex === "string" && tex.endsWith("/street/grove.webp"))
        forests.push(m);
    });
    function level(px, pz) {
      for (const tile of surfaces) {
        const x = px - tile.position.x,
          z = pz - tile.position.z;
        const {
          parameters: a,
          attributes: { position: v },
        } = tile.geometry;
        const n = a.widthSegments + 1;
        const lower = (u, max, get) => {
          let lo = 0,
            hi = max;
          while (hi - lo > 1) {
            const m = (hi + lo) >> 1;
            if (get(m) > u) hi = m;
            else lo = m;
          }
          return lo;
        };
        if (x < 0 || z < 0 || x > 128 || z > 128) continue;
        const i = lower(x, n - 1, (k) => v.getX(k)),
          j = lower(z, a.heightSegments, (k) => v.getZ(k * n));
        const k = i + j * n,
          dx = (x - v.getX(k)) / (v.getX(k + 1) - v.getX(k)),
          dz = (z - v.getZ(k)) / (v.getZ(k + n) - v.getZ(k));
        const y = (a) => v.getY(k + a);
        return (
          69 *
          (dx + dz < 1
            ? y(0) * (1 - dx - dz) + dx * y(1) + dz * y(n)
            : y(n + 1) * (dx + dz - 1) + (1 - dx) * y(n) + (1 - dz) * y(1))
        );
      }
    }
    const roots = [];
    for (const mesh of forests) {
      const { position: v, uv } = mesh.geometry.attributes;
      for (let i = 0; i + 23 < v.count; i += 24) {
        const id = Math.floor(3 * Math.min(uv.getX(i), uv.getX(i + 1)));
        const y =
          v.getY(i) +
          [0.036, 0.12, 0.09][id] * (v.getY(i + 2) - v.getY(i)) +
          0.14;
        const pos = p
          .clone()
          .set(
            (v.getX(i) + v.getX(i + 1)) * 0.5,
            y,
            (v.getZ(i) + v.getZ(i + 1)) * 0.5,
          );
        pos.applyMatrix4(mesh.matrixWorld);
        const ground = level(pos.x, pos.z);
        if (ground === undefined) continue;
        const x = (pos.x - p.x) * 69,
          z = (pos.z - p.z) * 69,
          m = x * d.x + z * d.z,
          side = x * d.z - z * d.x;
        if (m < -25 || m > 100 || Math.abs(side) > 24) continue;
        const h = pos.y * 69;
        roots.push(
          [m, side, h, ground, h - ground].map((a) => Number(a.toFixed(3))),
        );
      }
    }
    roots.sort((a, b) => b[4] - a[4]);
    return { end, forests: forests.length, surfaces: surfaces.length, roots };
  };
}
