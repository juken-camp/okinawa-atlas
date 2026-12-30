import type { Bore, PassGuide } from "./bores.ts";
import { maxGradeStep } from "./corner-grades.ts";
import limits from "./tiles.json" with { type: "json" };

// Additional longitudinal evidence on an existing, straight bridge.
// These figures describe no structural cross section or terrain cut.
export type Survey = {
  line: [number, number, number, number];
  length: number;
  pivot: number;
  level: number;
  slopes: [number, number];
};
type Height = (x: number, z: number) => number;
type Marks = ReadonlyMap<number, number>;

// OSM 164171568, westbound. JPCI 1998 pp.569-570, Fig.1.
// NWL + girder clearance + depth. The surveyed short span is 90 m
// with the bearing. The bridge starts about 8 m before the OSM link.
const guides: [string, string, Survey][] = [
  [
    "3504-1733",
    "69b3623d02041dcbd121193a2a143efa513935e9adebaf8f142bea251c44fd9e",
    {
      line: [10700, -34997, 10375, -35211],
      length: 200,
      pivot: 82,
      level: 80.418,
      slopes: [-0.00909, 0.00704],
    },
  ],
];
export function approachGuide(
  profiles: ReadonlyMap<string, unknown[]>,
  bores: ReadonlySet<Bore>,
  height: Height,
) {
  const active = new Map<Bore, PassGuide>();
  for (const [tile, key, s] of guides) {
    const packet = profiles.get(tile);
    if (!packet || packet[1] !== key || !Array.isArray(packet[3])) continue;
    // An exact registered bore object can reach the grade fitter only
    // after matching the lanes digest, row count, positions and bearing.
    const known = (packet[3] as Bore[]).filter((b) => bores.has(b));
    if (known.length !== 1) continue;
    const [x, z, a, b] = s.line.map((v) => v / 128);
    // Preserve a stronger measured bridge and its maximum approach.
    if (
      Object.values(limits.spanLimits).some((ranges) =>
        ranges.some(
          ([l, t, r, u]) =>
            Math.max(x, a) >= l - 7 &&
            Math.min(x, a) <= r + 7 &&
            Math.max(z, b) >= t - 7 &&
            Math.min(z, b) <= u + 7,
        ),
      )
    )
      continue;
    active.set(known[0], (p, y, step, marks) => {
      return !!fitPassDeck(p, y, step, marks, height, s);
    });
  }
  return active.size ? active : undefined;
}
// Apply only if a complete passage can be seated on the existing
// datum and both approaches can rejoin without touching another fix.
export function fitPassDeck(
  p: ArrayLike<number>,
  y: number[],
  step: number,
  marks: Marks,
  height: Height,
  s: Survey,
) {
  const [x, z, a, b] = s.line.map((v) => v / 128);
  const size = Math.hypot(a - x, b - z),
    distance = size * 69;
  if (
    !(
      step > 0 &&
      step <= 2 &&
      s.length >= 70 &&
      s.length <= 300 &&
      Math.abs(distance / s.length - 1) < 0.07 &&
      s.pivot > 0 &&
      s.pivot < s.length &&
      Math.abs(s.slopes[0]) < 0.04 &&
      Math.abs(s.slopes[1]) < 0.04
    )
  )
    return;
  const dx = (a - x) / size,
    dz = (b - z) / size,
    pivot = s.pivot;
  // Round the change of tangent over 12 m. The exact vertical curve
  // is unknown; keep the reported grade and the central support level.
  const level = (m: number) => {
    const h = m - pivot,
      t = Math.abs(h);
    return (
      s.level +
      (h < 0 ? -s.slopes[0] : s.slopes[1]) * (t < 6 ? (t * t) / 12 : t - 3)
    );
  };
  if (
    !(
      Math.abs(height(x, z) * 69 - level(0)) < 4 &&
      Math.abs(height(a, b) * 69 - level(distance)) < 4
    )
  )
    return;
  const n = y.length - 1;
  let first = n + 1,
    last = -1,
    start = 0,
    end = 0;
  const out = y.slice();
  for (let i = 0; i <= n; i++) {
    const k = i * 6,
      u = ((p[k] + p[k + 3]) * 0.5 - x) * 69,
      v = ((p[k + 2] + p[k + 5]) * 0.5 - z) * 69;
    const m = u * dx + v * dz;
    if (m < -0.7 || m > distance + 0.7 || Math.abs(u * dz - v * dx) > 0.65)
      continue;
    if (
      last !== -1 &&
      (last !== i - 1 ||
        Math.abs(Math.abs(m - end) / step - 1) > 0.07 ||
        (m - end) * (end - start) < 0)
    )
      return;
    if (last === -1) {
      first = i;
      start = m;
    }
    last = i;
    end = m;
    out[i] = level(m);
  }
  if (
    Math.abs(end - start) < distance - 2 * step ||
    Math.abs(((last - first) * step) / distance - 1) > 0.065
  )
    return;
  for (const i of marks.keys())
    if (i >= first - 45 / step && i <= last + 45 / step) return;
  const ease = (i: number, direction: number) => {
    const available = direction < 0 ? i : n - i;
    if (!available) return true;
    // A trip can begin part way down the approach. Keep the end and
    // its tangent, and check the shorter cubic against the same limits.
    const count = Math.min(available - 1, Math.round(40 / step));
    if (count * step < 20) return false;
    const stop = i + direction * count;
    const l = out[i],
      r = out[stop];
    const raise = out[i] - out[i - direction],
      rise = out[stop + direction] - out[stop];
    for (let k = 1; k < count; k++) {
      const t = k / count,
        u = 1 - t;
      out[i + k * direction] =
        l +
        (r - l) * t * t * (3 - 2 * t) +
        count * u * t * (u * raise - t * rise);
    }
    return true;
  };
  if (!ease(first, -1) || !ease(last, 1)) return;
  const lo = Math.max(0, first - Math.round(40 / step)),
    hi = Math.min(n, last + Math.round(40 / step));
  for (let i = lo; i <= hi; i++) {
    if (!(Math.abs(out[i] - y[i]) <= 6.5)) return;
    if (
      i &&
      Math.abs(out[i] - out[i - 1]) > maxGradeStep(p, step, i) * 69 + 1e-5
    )
      return;
    if (
      i &&
      i < n &&
      Math.abs(out[i + 1] + out[i - 1] - 2 * out[i]) > 0.035 * step + 1e-5
    )
      return;
  }
  for (let i = lo; i <= hi; i++) y[i] = out[i];
  return true;
}
