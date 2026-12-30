// Reference for tests and the optional gallery survey only.
import { size, pitch, margin } from "../drive/sky-exposure.ts";
const edge = size + margin * 2;
// Sweep through every vertical and horizontal grid crossing to obtain
// an independent high-resolution reference for a few street-level points.
export function roofReference(grid, i, j, y, n = 256) {
  const sum = [0, 0, 0, 0],
    den = [0, 0, 0, 0];
  for (let q = 0; q < n; q++) {
    const a = (Math.PI * 2 * (q + 0.5)) / n,
      u = Math.cos(a),
      v = Math.sin(a);
    let elevation = 0;
    for (let k = 0.5; k < margin; k++) {
      for (const component of [u, v]) {
        const d = k / Math.abs(component);
        if (d > margin) continue;
        const x = i + margin + Math.round(u * (d + 1e-9)),
          z = j + margin + Math.round(v * (d + 1e-9));
        elevation = Math.max(
          elevation,
          Math.atan2(grid.heights[z * edge + x] - y, d * pitch),
        );
      }
    }
    for (let r = 0; r < 4; r++) {
      const cosine = Math.max(0, [u, v, -u, -v][r]);
      sum[r] += Math.sin(elevation) * cosine;
      den[r] += cosine;
    }
  }
  return sum.map((x, k) => (255 * x) / den[k]);
}
