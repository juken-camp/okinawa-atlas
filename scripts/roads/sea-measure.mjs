// Full-resolution wayside coordinates, in metres. At a vertex,
// project onto the sum of both incident unit normals. This independent
// check needs neither the renderer’s rounded cells nor its neighbour links.
export function waterDistance(coast, u, v) {
  let best = Infinity,
    side = 0;
  for (const [X, Z, U, V] of coast) {
    const a = u - X,
      b = v - Z,
      length2 = U * U + V * V;
    if (!length2) continue;
    const t = Math.max(0, Math.min(1, (a * U + b * V) / length2));
    const d = (a - t * U) ** 2 + (b - t * V) ** 2;
    if (d > best + 1e-8) continue;
    if (d < best - 1e-8) side = 0;
    best = Math.min(best, d);
    side += (U * b - V * a) / Math.sqrt(length2);
  }
  return Number.isFinite(best) ? Math.sqrt(best) * Math.sign(side) : NaN;
}
