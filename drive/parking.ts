import { clearance } from "./rooftop.ts";

// One row along the longest edge of an OSM surface lot. A compact car
// must fit inside the polygon including all corners, with an exit aisle.
export function lotRow(ring: number[], estimate = true) {
  const points = [];
  let longest = 0,
    angle = 0,
    index = 0;
  let xmin = Infinity,
    zmin = Infinity,
    xmax = -Infinity,
    zmax = -Infinity;
  for (let i = 0; i < ring.length; i += 2) {
    const x = ring[i],
      z = ring[i + 1];
    points.push({ x, y: z });
    xmin = Math.min(xmin, x);
    zmin = Math.min(zmin, z);
    xmax = Math.max(xmax, x);
    zmax = Math.max(zmax, z);
    const j = (i + 2) % ring.length,
      dx = ring[j] - x,
      dz = ring[j + 1] - z;
    if (dx * dx + dz * dz > longest) {
      longest = dx * dx + dz * dz;
      angle = Math.atan2(dz, dx);
      index = i;
    }
  }
  const x = ring[index],
    z = ring[index + 1],
    u = Math.cos(angle),
    v = Math.sin(angle);
  const sign =
    ((xmin + xmax) / 2 - x) * -v + ((zmin + zmax) / 2 - z) * u < 0 ? -1 : 1;
  const bays = [];
  const length = Math.sqrt(longest);
  if (estimate && longest > 55 && xmax - xmin > 6 && zmax - zmin > 6) {
    for (let i = 2; i + 1.25 < length - 0.35; i += 2.5) {
      const X = x + u * i - v * sign * 3.05,
        Z = z + v * i + u * sign * 3.05;
      if (
        clearance(points, X, Z) < 2.32 ||
        clearance(points, X - v * sign * 3.8, Z + u * sign * 3.8) < 1.1
      )
        continue;
      const seed =
        (Math.imul(Math.round(X * 10), 73856093) ^
          Math.imul(Math.round(Z * 10), 19349663)) >>>
        0;
      if (seed % 10 < 6)
        bays.push({
          x: X,
          z: Z,
          yaw: Math.atan2(v * sign, -u * sign) + (seed % 3 === 0 ? Math.PI : 0),
          seed,
        });
    }
  }
  return { x, z, xmin, xmax, zmin, zmax, angle, sign, length, bays };
}
