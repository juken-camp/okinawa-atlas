import type { Details } from "./details.ts";
import type { Station } from "./openings.ts";
import { BRIDGE } from "../street-profile.ts";

// Read only the wall segments already exported by the active lots.
// The natural height field is coarse. Where excavating the road leaves
// a void below a lot, retain the bank on its existing boundary. Do not
// project from an upper road, reconstruct a building or add a collision.
type Part = {
  x: number;
  z: number;
  dx: number;
  dz: number;
  len: number;
  y: number;
  rise: number;
  clear: number;
  r2: number;
};
const cell = (x: number, z: number) =>
  Math.floor(x * 2) * 65536 + Math.floor(z * 2);
const range = 215 / 69;

export function retainLots(
  b: Details,
  samples: Station[],
  at: number,
  y: (s: Station) => number,
  under: Uint8Array,
  walls: number[][],
  cuts: number[][],
  height: (x: number, z: number) => number,
) {
  if (!walls.length || !samples.length) return 0;
  const bins = new Map<number, Part[]>();
  const grid = (n: number) => Math.floor(n * 2);
  function add(
    x: number,
    z: number,
    dx: number,
    dz: number,
    low: number,
    rise: number,
    clear: number,
    radius: number,
  ) {
    const midX = x + dx * 0.5,
      midZ = z + dz * 0.5;
    if (
      Math.abs(midX - b.ox) > range + 1.6 ||
      Math.abs(midZ - b.oz) > range + 1.6
    )
      return;
    if (height(midX, midZ) * 69 - low - rise * 0.5 < 1.0) return;
    const r = radius / 69;
    const p = {
      x,
      z,
      dx,
      dz,
      len: dx * dx + dz * dz || 1,
      y: low,
      rise,
      clear: clear / 69,
      r2: r * r,
    };
    for (
      let i = grid(x + Math.min(dx, 0) - r);
      i <= grid(x + Math.max(dx, 0) + r);
      i++
    )
      for (
        let j = grid(z + Math.min(dz, 0) - r);
        j <= grid(z + Math.max(dz, 0) + r);
        j++
      ) {
        const key = i * 65536 + j;
        const bucket = bins.get(key);
        if (bucket) bucket.push(p);
        else bins.set(key, [p]);
      }
  }
  for (let i = 1; i < samples.length; i++) {
    const s = samples[i - 1],
      t = samples[i];
    if (
      Math.abs(s.m - at) > 273 ||
      s.span ||
      t.span ||
      (s.bits | t.bits) & BRIDGE ||
      under?.[s.index] ||
      under?.[t.index]
    )
      continue;
    const clearance = Math.max(s.width * 0.5 + 0.35, Math.abs(s.offset) + 1.6);
    add(s.x, s.z, t.x - s.x, t.z - s.z, y(s), y(t) - y(s), clearance, 18.6);
  }
  for (let i = 0; i < cuts.length; i++) {
    if (i === 3) continue; // Neither the underside nor the top of a flyover.
    const line = cuts[i];
    for (let k = 4; k < line.length; k += 4) {
      const w = line[k + 3];
      if (!w) continue;
      add(
        line[k - 4],
        line[k - 3],
        line[k] - line[k - 4],
        line[k + 1] - line[k - 3],
        69 * line[k - 2],
        69 * (line[k + 2] - line[k - 2]),
        w * 0.5 + 0.18,
        w * 0.5 + 9.7,
      );
    }
  }
  if (!bins.size) return 0;
  const floor = (x: number, z: number) => {
    const items = bins.get(cell(x, z));
    let h = Infinity;
    if (!items) return h;
    for (const p of items) {
      const u = x - p.x,
        v = z - p.z,
        t = Math.max(0, Math.min(1, (u * p.dx + v * p.dz) / p.len));
      const d = (u - p.dx * t) ** 2 + (v - p.dz * t) ** 2;
      if (d > p.r2) continue;
      if (d < p.clear * p.clear) return Infinity;
      h = Math.min(h, p.y + p.rise * t);
    }
    return h;
  };
  const cx = samples.reduce((a, p) =>
    Math.abs(p.m - at) < Math.abs(a.m - at) ? p : a,
  );
  let total = 0;
  for (const lines of walls) {
    for (let k = 0; k + 3 < lines.length; k += 4) {
      const x = lines[k],
        z = lines[k + 1],
        u = lines[k + 2],
        v = lines[k + 3];
      if (
        Math.max(x, u) < cx.x - range ||
        Math.min(x, u) > cx.x + range ||
        Math.max(z, v) < cx.z - range ||
        Math.min(z, v) > cx.z + range
      )
        continue;
      const dx = u - x,
        dz = v - z,
        len = Math.hypot(dx, dz);
      if (len < 0.04 / 69) continue;
      const n = Math.ceil((len * 69) / 2.4);
      const top = Math.min(height(x, z), height(u, v)) * 69 - 3.31;
      let a = floor(x, z);
      const nx = -dz / len,
        nz = dx / len;
      let start = -1,
        low = Infinity;
      for (let i = 1; i <= n; i++) {
        const d = floor(x + (dx * i) / n, z + (dz * i) / n);
        if (Math.min(a, d) < top + 0.42) {
          if (start < 0) start = i - 1;
          low = Math.min(low, a, d);
        }
        a = d;
        if (start < 0 || (i < n && d < top + 0.42)) continue;
        const m = (start * len * 69) / n - 0.069,
          end = (i * len * 69) / n + 0.069;
        const depth = top - low + 1.36;
        const section = (s: number) => {
          const row = b.row(
            { x: x + (nz * s) / 69, z: z - (nx * s) / 69, nx, nz },
            top,
            [
              [-0.248, -depth, 0x47483c],
              [-0.128, -0.12, 0xa5a294],
              [-0.094, 0, 0x7d7b6f],
              [0.094, 0, 0x7d7b6f],
              [0.128, -0.12, 0xa5a294],
              [0.248, -depth, 0x47483c],
            ],
          );
          b.retaining.push(row, s, depth);
          return row;
        };
        const l = section(m),
          r = section(end);
        b.strip(l, r, 6);
        b.cap(l, 6);
        b.cap(r, 6);
        b.faces.push(l, r, l + 5, l + 5, r, r + 5);
        total++;
        start = -1;
        low = Infinity;
      }
    }
  }
  return total;
}
