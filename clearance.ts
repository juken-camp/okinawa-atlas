// Index the swept camera corridor in 8.6 m cells. Keep OSM centerlines intact.
type Point = { x: number; z: number };
export function corridor(at: (t: number) => Point, length: number) {
  const grid = new Map<string, Point[]>();
  const n = Math.max(1, Math.ceil(length / 1.4));
  for (let i = 0; i <= n; i++) {
    const p = at(i / n),
      key = Math.floor(p.x * 8) + ":" + Math.floor(p.z * 8);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key)!.push(p);
  }
  return (b: number[], u: number, v: number) => {
    const margin = 0.038;
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    for (let i = 1; i < b.length; i += 2) {
      const x = u + b[i] / 128,
        z = v + b[i + 1] / 128;
      minX = Math.min(x, minX);
      maxX = Math.max(x, maxX);
      minZ = Math.min(z, minZ);
      maxZ = Math.max(z, maxZ);
    }
    for (let a = Math.floor((minX - margin) * 8); a <= (maxX + margin) * 8; a++)
      for (
        let c = Math.floor((minZ - margin) * 8);
        c <= (maxZ + margin) * 8;
        c++
      )
        for (const p of grid.get(a + ":" + c) || []) {
          if (
            p.x < minX - margin ||
            p.x > maxX + margin ||
            p.z < minZ - margin ||
            p.z > maxZ + margin
          )
            continue;
          let inside = false;
          for (let i = 1, j = b.length - 2; i < b.length; j = i, i += 2) {
            const x = u + b[j] / 128,
              z = v + b[j + 1] / 128,
              dx = (b[i] - b[j]) / 128,
              dz = (b[i + 1] - b[j + 1]) / 128;
            const t = Math.min(
              1,
              Math.max(
                0,
                ((p.x - x) * dx + (p.z - z) * dz) / (dx * dx + dz * dz || 1),
              ),
            );
            if ((p.x - x - t * dx) ** 2 + (p.z - z - t * dz) ** 2 < margin ** 2)
              return true;
            if (z > p.z !== z + dz > p.z && p.x < x + (dx * (p.z - z)) / dz)
              inside = !inside;
          }
          if (inside) return true;
        }
    return false;
  };
}
