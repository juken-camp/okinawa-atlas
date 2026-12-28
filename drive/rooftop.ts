// Local plan coordinates in metres. Survey footprints say nothing about
// equipment: reserve a clear disc entirely inside the mapped perimeter.
type Point = { x: number; y: number };
export function clearance(ring: Point[], x: number, z: number) {
  let inside = false,
    best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j],
      b = ring[i],
      dx = b.x - a.x,
      dz = b.y - a.y;
    if (a.y > z !== b.y > z && x < a.x + (dx * (z - a.y)) / dz)
      inside = !inside;
    const t = Math.max(
      0,
      Math.min(1, ((x - a.x) * dx + (z - a.y) * dz) / (dx * dx + dz * dz || 1)),
    );
    best = Math.min(best, (x - a.x - t * dx) ** 2 + (z - a.y - t * dz) ** 2);
  }
  return inside ? Math.sqrt(best) : 0;
}

export function roofSite(ring: Point[], height: number, seed: number) {
  if (ring.length < 3 || height < 3 || seed % 7 === 1) return;
  let x = 0,
    z = 0,
    yaw = 0,
    longest = 0,
    area = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      dx = b.x - a.x,
      dz = b.y - a.y;
    area += a.x * b.y - b.x * a.y;
    x += a.x;
    z += a.y;
    const length = dx * dx + dz * dz;
    if (length > longest) {
      longest = length;
      yaw = Math.atan2(-dz, dx);
    }
  }
  if (Math.abs(area) < 80) return;
  x /= ring.length;
  z /= ring.length;
  const kind: "reservoir" | "solar" | "condenser" =
    height > 14 || seed % 5 === 0
      ? "condenser"
      : seed % 4 === 0
        ? "solar"
        : "reservoir";
  const scale = 0.87 + ((seed >>> 6) % 25) / 100;
  const radius =
    (kind === "condenser" ? 1.19 : kind === "solar" ? 2.16 : 1.07) * scale +
    0.65;
  // Alternate corners deterministically. Cap work on complex campus outlines.
  for (const t of [0.62, 0.33, 0]) {
    for (let i = 0; i < (t === 0 ? 1 : Math.min(5, ring.length)); i++) {
      const a = ring[((seed >>> 11) + i) % ring.length];
      const u = x + t * (a.x - x),
        v = z + t * (a.y - z);
      if (clearance(ring, u, v) < radius) continue;
      return {
        kind,
        x: u,
        z: v,
        yaw,
        h:
          scale *
          (kind === "condenser" ? 1.458 : kind === "solar" ? 0.786 : 1.955),
      };
    }
  }
}
