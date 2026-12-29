// Vertical intersections against the real indexed or triangle-list buffers.
// Inputs and results are in scene metres, relative to a nearby local origin.
export function surfaceAt(
  g,
  ox = 0,
  oz = 0,
  left = 0,
  top = 0,
  radius = 140,
  unit = 69,
) {
  const { position } = g.attributes,
    index = g.index;
  const cells = new Map();
  const key = (x, z) => Math.floor(x / 8) * 65536 + Math.floor(z / 8);
  const id = (n) => (index ? index.getX(n) : n);
  const X = (i) => position.getX(i) * unit + (left - ox) * 69;
  const Z = (i) => position.getZ(i) * unit + (top - oz) * 69;
  const last = Math.min(
    g.drawRange.start + g.drawRange.count,
    index?.count ?? position.count,
  );
  for (let i = g.drawRange.start; i < last; i += 3) {
    const a = id(i),
      b = id(i + 1),
      c = id(i + 2);
    const x = X(a),
      z = Z(a),
      u = X(b),
      v = Z(b),
      r = X(c),
      s = Z(c);
    const x0 = Math.max(-radius, Math.min(x, u, r)),
      x1 = Math.min(radius, Math.max(x, u, r));
    const z0 = Math.max(-radius, Math.min(z, v, s)),
      z1 = Math.min(radius, Math.max(z, v, s));
    if (x0 > x1 || z0 > z1) continue;
    const det = (u - x) * (s - z) - (r - x) * (v - z);
    if (Math.abs(det) < 1e-8) continue;
    const f = {
      a,
      b,
      c,
      x,
      z,
      m: (s - z) / det,
      n: (x - r) / det,
      p: (z - v) / det,
      q: (u - x) / det,
    };
    for (let i = Math.floor(x0 / 8); i <= Math.floor(x1 / 8); i++)
      for (let j = Math.floor(z0 / 8); j <= Math.floor(z1 / 8); j++) {
        const h = i * 65536 + j;
        if (!cells.has(h)) cells.set(h, []);
        cells.get(h).push(f);
      }
  }
  return (x, z, visible) => {
    let best;
    for (const f of cells.get(key(x, z)) ?? []) {
      const dx = x - f.x,
        dz = z - f.z;
      const u = f.m * dx + f.n * dz,
        v = f.p * dx + f.q * dz,
        w = 1 - u - v;
      if (Math.min(u, v, w) < -1e-6) continue;
      const { a, b, c } = f;
      if (visible && !visible(a, b, c, w, u, v)) continue;
      const y =
        (position.getY(a) * w + position.getY(b) * u + position.getY(c) * v) *
        unit;
      best = Math.max(best ?? -Infinity, y);
    }
    return best;
  };
}

// Include the underside of a slab or engineered fill when looking
// for an opening under the asphalt. Do not count any overhead beams.
export function foundationGap(scene, p, radius = 140, batch = "road-steel") {
  const steel = scene.getObjectByName(batch);
  if (!steel?.visible) return (u, w, level, terrain) => level - terrain;
  const pos = steel.geometry.attributes.position;
  const scale = 69 * steel.scale.y,
    origin = 69 * steel.position.y;
  const pad = surfaceAt(
    steel.geometry,
    p.x,
    p.z,
    steel.position.x,
    steel.position.z,
    radius,
    69 * steel.scale.x,
  );
  return (u, w, level, terrain) => {
    const gap = level - terrain;
    if (gap <= 0.02) return gap;
    const below = pad(
      u,
      w,
      (a, b, c, x, y, z) =>
        (pos.getY(a) * x + pos.getY(b) * y + pos.getY(c) * z) * scale +
          origin <=
        level + 0.003,
    );
    return below == null ? gap : Math.min(gap, level - (below + origin));
  };
}
