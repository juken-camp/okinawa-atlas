// Decorative foot traffic only. All placement is deterministic for the
// same route and surroundings, independent of an actual pedestrian count.
export type Footing = {
  x: number;
  z: number;
  dx: number;
  dz: number;
  w: number;
};
const smooth = (x: number) => {
  x = Math.min(1, Math.max(0, x));
  return x * x * (3 - 2 * x);
};
export function footfall(
  p: Footing,
  cover: (x: number, z: number) => number,
  homes: number,
  shops: number,
) {
  // Ignore the centreline. A wide strip of asphalt is also "built" in
  // WorldCover. Sample the fronts of the blocks on both sides instead.
  let count = 0,
    built = 0;
  for (const across of [-31, -15, 15, 31]) {
    for (const along of [-12, 12]) {
      const code = cover(
        p.x + across * p.dz + along * p.dx,
        p.z - across * p.dx + along * p.dz,
      );
      if (!code) continue;
      count++;
      if (code === 50) built++;
    }
  }
  const density = count > 2 ? built / count : Math.min(1, homes / 12);
  const openings = smooth((homes + 1.4 * shops - 1) / 14);
  const storefront = Math.min(0.23, shops * 0.033);
  const busy = smooth((density - 0.125) / 0.75);
  // In agricultural and wooded areas leave long stretches unoccupied.
  // A single new footprint cannot turn a sparse lane into a busy street.
  return Math.min(
    1,
    (p.w < 2.6 ? 0.18 : 0.085) + 0.43 * busy + 0.31 * openings + storefront,
  );
}

export function footTraffic() {
  const state = new Map<number, { m: number; allow: boolean }>();
  // Hold the choice during each visible encounter. Re-evaluate at the
  // edge of the scene or after a seek instead of spawning people beside
  // the viewer as the 10m land classes and building LODs change.
  return function admit(
    id: number,
    seed: number,
    station: number,
    m: number,
    probability: () => number,
  ) {
    const key = seed * 256 + id;
    const old = state.get(key);
    if (old && Math.abs(old.m - m) < 3.5 && Math.abs(m - station) < 65) {
      old.m = m;
      return old.allow;
    }
    let x = Math.imul((seed + 7127) ^ (id * 13819), 0x85ebca6b);
    x = Math.imul(x ^ (x >>> 13), 0x7feb352d);
    const allow = ((x ^ (x >>> 16)) >>> 0) / 4294967296 < probability();
    if (state.size >= 256) state.clear();
    state.set(key, { m, allow });
    return allow;
  };
}

// Passing distance within a shared walkway. Return an offset from the
// centre on the actor's side, bounded by the visual walkway, not a lane.
export function passOffset(
  width: number,
  gap: number,
  eye: number,
  centre: number,
) {
  const path = width < 2.6;
  const min = path ? 0.21 : width * 0.5 + 0.35;
  const max = path ? Math.max(0.6, width * 0.5 - 0.21) : width * 0.5 + 1.5;
  if (gap >= 6.5 || Math.abs(centre - eye) >= 0.94) return centre;
  const other =
    eye >= (min + max) * 0.5
      ? Math.max(min, eye - 0.96)
      : Math.min(max, eye + 0.96);
  return centre + (other - centre) * smooth((6.5 - gap) / 4.8);
}
