// Cross the loaded building wall segments with each *actual* ribbon section.
// Keep raw intersections separate from occupied body/headroom (space.mjs).
function* cuts(samples, n) {
  for (let k = 0; k < samples.length; k++) {
    const a = samples[k],
      b = samples[k + 1];
    yield a;
    if (!b) break;
    for (let i = 1; i < n; i++) {
      const r = i / n;
      const row = (r < 0.5 ? a : b).slice();
      for (const j of [0, 1, 3, 4, 6, 7, 8, 16, 17])
        if (a[j] != null && b[j] != null) row[j] = a[j] + (b[j] - a[j]) * r;
      yield row;
    }
  }
}

export function facadeTest(samples, walls, mode, focus, n = 1) {
  const out = {
    segments: walls.length / 4,
    stations: 0,
    body: [],
    paved: [],
    edges: [],
  };
  for (const r of cuts(samples, n)) {
    const [m, x, , z, X, , Z, w, offset] = r;
    if (Math.abs(m - focus) > 90 || r[11] & 1 || r[12]) continue;
    out.stations++;
    const U = X - x,
      V = Z - z,
      span = Math.hypot(U, V) * 69;
    if (!span) continue;
    const walk = mode === "walk";
    const base =
      w < 2.6
        ? 0.16
        : r[13] > 0.5 || r[11] & 256
          ? walk
            ? 1.29
            : 0.64
          : w < 4.5 && !walk && r[13] > -0.5
            ? 0.45
            : 1.95;
    const rr = w * 0.5 + (r[16] ?? base),
      ll = w * 0.5 + (r[17] ?? base);
    // Count each level (body, road, each verge) at most once per station.
    let left = false,
      right = false,
      paved = false,
      body = false;
    for (let j = 0; j < walls.length; j += 4) {
      const a = walls[j],
        b = walls[j + 1],
        dx = walls[j + 2] - a,
        dz = walls[j + 3] - b;
      const cross = V * dx - U * dz;
      if (Math.abs(cross) < 1e-13) continue;
      const t = ((a - x) * dz - (b - z) * dx) / -cross;
      const u = ((a - x) * V - (b - z) * U) / -cross;
      if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      const s = (t - 0.5) * span;
      if (Math.abs(s - offset) < (walk ? 0.27 : 0.84)) body = true;
      if (Math.abs(s) <= w * 0.5) paved = true;
      if (s >= w * 0.5 && s <= ll) left = true;
      if (s <= -w * 0.5 && s >= -rr) right = true;
    }
    if (left) out.edges.push(+m.toFixed(2));
    if (right) out.edges.push(-m.toFixed(2));
    if (paved) out.paved.push(+m.toFixed(2));
    if (body) out.body.push(+m.toFixed(2));
  }
  return out;
}
