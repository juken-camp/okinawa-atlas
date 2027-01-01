// A pedestrian follows the length of their own walking line. Simply adding
// a sideways offset to a moving centreline makes them walk backwards on
// the inside of tight bends and jump when the sampled width changes.
import type { BufferGeometry } from "three";
import type { Footing } from "./street-life.ts";
import { walkingLine } from "./walk-flow.ts";

const span = 6; // smooth over about nine metres on either side
const maxLoop = 9;
const guard = maxLoop + 2;
const mid = span + guard;
const size = 2 * mid + 2;

export function walkingCourse() {
  const x = new Float64Array(size),
    z = new Float64Array(size),
    rawX = new Float64Array(size),
    rawZ = new Float64Array(size),
    s = new Float64Array(size),
    width = new Float64Array(size),
    cx = new Float64Array(size + 2),
    cz = new Float64Array(size + 2);

  // Where the offset crosses itself, both legs have the same inner
  // corner. Collapse the little loop before measuring the walking line.
  function trim() {
    // Test each span against the original polyline. Overlapping turns
    // must not change when an earlier loop leaves the working set.
    rawX.set(x);
    rawZ.set(z);
    for (let a = 0; a < size - 2; a++) {
      const u = rawX[a + 1] - rawX[a], v = rawZ[a + 1] - rawZ[a];
      for (let b = a + 2; b < size - 1 && b <= a + maxLoop; b++) {
        const f = rawX[b + 1] - rawX[b], h = rawZ[b + 1] - rawZ[b];
        const det = u * h - v * f;
        if (Math.abs(det) < 1e-8) continue;
        const dx = rawX[b] - rawX[a], dz = rawZ[b] - rawZ[a];
        const i = (dx * h - dz * f) / det, j = (dx * v - dz * u) / det;
        if (i < 0 || i > 1 || j < 0 || j > 1) continue;
        for (let k = a + 1; k <= b; k++) {
          x[k] = rawX[a] + i * u;
          z[k] = rawZ[a] + i * v;
        }
        break;
      }
    }
  }
  function line(at: number, values: Float64Array) {
    let j = 0;
    while (j < size - 2 && s[j + 1] <= at) j++;
    const t = (at - s[j]) / (s[j + 1] - s[j] || 1);
    return values[j] + t * (values[j + 1] - values[j]);
  }

  return function course(
    p: Footing & { m: number },
    side: number,
    dir: number,
    g: BufferGeometry,
    length: number,
    ox: number,
    oz: number,
    metres: number,
  ): Footing | undefined {
    const pos = g.getAttribute("position"), widths = g.getAttribute("roadWidth");
    if (
      typeof g.userData.footLift === "function" ||
      pos?.itemSize !== 3 || widths?.itemSize !== 1 ||
      pos.count !== widths.count || pos.count < 6 || pos.count % 2 ||
      !Number.isFinite(length + metres + ox + oz) ||
      !(length > 0 && p.m >= 0 && p.m <= length && metres > 0)
    ) return;
    const n = pos.count / 2 - 1;
    const station = p.m / length * n;
    const i = Math.min(n - 1, Math.floor(station)), t = station - i;
    const step = length / n;
    if (!(step >= 0.8 && step <= 2.5) ||
      widths.getX(2 * Math.round(station)) !== p.w
    ) return;

    // Reuse a fixed-size window. The midpoint of a public sample does
    // not depend on which edge comes first. Extend the end chords when
    // the window straddles either terminal of a short route.
    let weight = 0;
    for (let j = 0; j < size + 2; j++) {
      const k = i + j - mid - 1;
      const a = 2 * Math.max(0, Math.min(n, k));
      cx[j] = (pos.getX(a) + pos.getX(a + 1)) * 0.5 * metres - ox;
      cz[j] = (pos.getZ(a) + pos.getZ(a + 1)) * 0.5 * metres - oz;
      if (k < 0 || k > n) {
        const b = k < 0 ? 2 : a - 2;
        const d = k < 0 ? -k : k - n;
        const bx = (pos.getX(b) + pos.getX(b + 1)) * 0.5 * metres - ox;
        const bz = (pos.getZ(b) + pos.getZ(b + 1)) * 0.5 * metres - oz;
        cx[j] += d * (cx[j] - bx);
        cz[j] += d * (cz[j] - bz);
      }
      if (!Number.isFinite(cx[j] + cz[j])) return;
      if (j > 0 && j <= size) {
        const w = widths.getX(a);
        if (!(w > 0 && w <= 50) || w !== widths.getX(a + 1)) return;
        width[j - 1] = w;
      }
      // Preserve the existing pose on straight streets. Taper the
      // influence of bends near the edges of the averaging interval.
      if (j >= 3 && weight < 1) {
        const distance = Math.abs(j - 2.5 - mid - t);
        if (distance >= span + 2) continue;
        const taper = Math.min(1, (span + 2 - distance) / 3);
        const change = Math.abs(width[j - 2] - width[j - 3]);
        const bend = Math.abs(cx[j] + cx[j - 2] - 2 * cx[j - 1]) +
          Math.abs(cz[j] + cz[j - 2] - 2 * cz[j - 1]);
        // Allow for centreline quantisation on the more distant islands.
        const strength = change > 0.01 ? 1 : Math.min(1, (bend - 0.09) / 0.23);
        weight = Math.max(weight, taper * strength);
      }
    }
    if (Math.abs(cx[mid + 1] - p.x) > step + 0.2 ||
        Math.abs(cz[mid + 1] - p.z) > step + 0.2) return;
    if (weight === 0) return p;
    weight = weight * weight * (3 - 2 * weight);
    for (let j = 0; j < size; j++) {
      const ux = cx[j + 2] - cx[j], uz = cz[j + 2] - cz[j];
      const chord = Math.sqrt(ux * ux + uz * uz);
      if (chord < 0.1) return;
      const amount = side * walkingLine(width[j], dir, 0, 0) / chord;
      x[j] = cx[j + 1] + uz * amount;
      z[j] = cz[j + 1] - ux * amount;
    }
    trim();
    // Average distances, not points. Interpolation on this line preserves
    // the curb at a corner, with no frame history or moving average delay.
    let d = 0;
    for (let j = 1; j < size; j++) {
      const ux = x[j] - x[j - 1], uz = z[j] - z[j - 1];
      s[j] = s[j - 1] + Math.sqrt(ux * ux + uz * uz);
      if (j >= mid - span && j <= mid + span) d += s[j];
    }
    d = (d + (s[mid + span + 1] - s[mid - span]) * t) / (2 * span + 1);
    const dx = line(d + 0.9, x) - line(d - 0.9, x);
    const dz = line(d + 0.9, z) - line(d - 0.9, z);
    const metre = Math.sqrt(dx * dx + dz * dz);
    if (!(metre > 0.1)) return;
    const w = width[mid] + (width[mid + 1] - width[mid]) * t;
    const centre = side * walkingLine(w, dir, 0, 0);
    const ax = dx / metre, az = dz / metre;
    const vx = p.dx + weight * (ax - p.dx), vz = p.dz + weight * (az - p.dz);
    const sizeV = Math.sqrt(vx * vx + vz * vz);
    if (!(sizeV > 0.1)) return;
    // The caller applies gait drift, passing and obstacle constraints in
    // this tangent frame before testing the actual footprint and grade.
    return {
      w, dx: vx / sizeV, dz: vz / sizeV,
      x: p.x + weight * (line(d, x) - az * centre - p.x),
      z: p.z + weight * (line(d, z) + ax * centre - p.z),
    };
  };
}
