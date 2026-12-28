// Foreground decoration is estimated and placed only in the unused space
// in front of a wall. Inputs use the local metre frame of neighbourhood().
export type Entrance = {
  x: number;
  z: number;
  angle: number;
  w: number;
  clear: number;
  seed: number;
  home: boolean;
};
export type Bed = {
  x: number;
  z: number;
  angle: number;
  y: number;
  seed: number;
  length: number;
  screen: boolean;
  end: number;
  corners: number[];
};
export type Survey = {
  ground: (x: number, z: number) => number;
  excluded: (x: number, z: number) => boolean;
  occupied: (x: number, z: number, r: number) => boolean;
  nearest: (
    x: number,
    z: number,
  ) => { d: number; w: number; under?: number | boolean };
};

export function gardenBed(site: Entrance, q: Survey, decorate: boolean) {
  const { x, z, angle, w, clear, seed, home } = site;
  if (clear < 2.89 || w < 6 || x * x + z * z > 67 ** 2) return;
  const screen = home && w >= 7.32 && clear >= 3.7 && (seed >>> 8) % 5 !== 0;
  // Do not change the site's type or dimensions as it enters or leaves
  // the instance budget. The centre of the doorway stays unobstructed.
  if (screen && !decorate) return;
  const length = screen ? (w >= 9 ? 2.8 : w >= 8.2 ? 2.4 : 2) : 1.36;
  const radius = screen ? 0.86 : 0.53;
  const depth = Math.min(screen ? 3.05 : 2.52, clear - radius - 0.25);
  if (depth - radius < 1.5) return;
  const C = Math.cos(angle),
    S = Math.sin(angle);
  const preferred = seed & 1 ? 1 : -1;
  // Leave >2.5m clear at the centre for the entrance. The screen runs
  // behind a short planted bed, never the entire width of a property.
  for (const end of [preferred, -preferred]) {
    const side = end * (0.5 * (w - length) - 0.37);
    const bx = x + side * C + depth * S,
      bz = z - side * S + depth * C;
    if (q.excluded(bx, bz) || q.occupied(bx, bz, 0.95)) continue;
    const y = q.ground(bx, bz);
    const ring: number[] = [];
    let open = true;
    for (const v of [-radius, 0, radius]) {
      if (!open) break;
      for (const fraction of [-0.5, 0, 0.5]) {
        const h = length * fraction;
        const a = bx + C * h + v * S,
          b = bz - S * h + v * C;
        if (q.excluded(a, b) || Math.abs(q.ground(a, b) - y) > 0.095) {
          open = false;
          break;
        }
        const near = q.nearest(a, b);
        if (near.under || near.d < near.w * 0.5 + (near.w < 2.6 ? 0.85 : 2.1)) {
          open = false;
          break;
        }
        if (q.occupied(a, b, 0.34)) {
          open = false;
          break;
        }
        if (v && h) ring.push(a, b);
      }
    }
    if (open) {
      const corners = [
        ...ring.slice(0, 4),
        ...ring.slice(6, 8),
        ...ring.slice(4, 6),
      ];
      return { x: bx, z: bz, angle, y, seed, length, screen, end, corners };
    }
  }
}
