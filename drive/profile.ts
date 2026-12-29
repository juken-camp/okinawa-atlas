import { cornerGrades } from "./roads/corner-grades.ts";
import { MathUtils } from "three";
// Estimate a continuous road deck from DEM samples. Suppress short terrain
// spikes at retaining walls and bridges. Keep the surveyed XY centreline.
export function deck(points: number[], length: number) {
  const n = points.length / 6;
  const step = length / Math.max(1, n - 1);
  const h = Array.from({ length: n }, (_, i) => points[6 * i + 1]);
  const profile = cornerGrades(points, smoothProfile(h, step), step);
  for (let i = 0; i < n; i++)
    points[6 * i + 1] = points[6 * i + 4] = profile[i];
  return (t: number) => {
    const i = MathUtils.clamp(t, 0, 1) * (n - 1),
      a = Math.floor(i);
    return MathUtils.lerp(profile[a], profile[Math.min(n - 1, a + 1)], i - a);
  };
}

export function smoothProfile(h: number[], step: number) {
  const n = h.length;
  const filtered = h.map((v, i) => {
    const window = h.slice(Math.max(0, i - 4), i + 5).sort((a, b) => a - b);
    return window[Math.floor(window.length / 2)];
  });
  // A symmetric Lipschitz envelope bounds the uphill and downhill grades.
  const upper = filtered.slice(),
    lower = filtered.slice(),
    limit = (step * 0.145) / 69;
  for (const sign of [1, -1]) {
    for (let i = sign > 0 ? 1 : n - 2; i >= 0 && i < n; i += sign) {
      upper[i] = Math.max(upper[i], upper[i - sign] - limit);
      lower[i] = Math.min(lower[i], lower[i - sign] + limit);
    }
  }
  return filtered.map((_, i) => {
    let y = 0;
    for (let j = -3; j <= 3; j++) {
      const k = MathUtils.clamp(i + j, 0, n - 1);
      y += ((4 - Math.abs(j)) * (upper[k] + lower[k])) / 32;
    }
    return y;
  });
}
