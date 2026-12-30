import * as T from "three";
import { limitBoreApproaches } from "./corner-grades.ts";
import { smoothProfile } from "../profile.ts";
import {
  passFor,
  traceBore,
  portalLevels,
  type Bore,
  type PassGuide,
} from "./bores.ts";

type Entry = {
  guides?: Set<PassGuide>;
  approaches: Map<number, number>;
  seen: Set<string>;
  marks: Map<number, number>;
};
const seen = new WeakMap<T.BufferGeometry, Entry>();

// Project the whole tagged chain even if the trip begins inside the
// mountain. Refit once when a new chain actually coincides with this leg.
export function boreGrades(
  g: T.BufferGeometry,
  length: number,
  bores: Bore[],
  height: (x: number, z: number) => number,
) {
  if (!bores.length || !g.userData.relief) return false;
  let state = seen.get(g);
  if (!state) {
    state = { approaches: new Map(), seen: new Set(), marks: new Map() };
    seen.set(g, state);
  }
  const p = g.attributes.position as T.BufferAttribute,
    n = p.count / 2 - 1,
    step = length / n,
    data = g.userData;
  const field = passFor(height);
  let added = false;
  let newSurvey = false;
  const { marks, approaches } = state;
  for (const b of bores) {
    const key = b.line[0].join(",");
    if (state.seen.has(key)) continue;
    state.seen.add(key);
    const level = portalLevels(b, height);
    if (!level) continue;
    const guide = field?.guide?.get(b);
    if (guide) {
      (state.guides ??= new Set()).add(guide);
      newSurvey = true;
    }
    traceBore(b, p, n, step, (run) => {
      data.boreFit ??= new Uint8Array(n + 1);
      for (const hit of run) {
        const y = level.road(hit.m);
        const tangent =
          hit.m < step * 1.5
            ? level.begin
            : hit.m > level.length - step * 1.5
              ? level.endGrade
              : undefined;
        if (tangent !== undefined) approaches.set(hit.index, tangent);
        marks.set(hit.index, y);
        data.boreFit[hit.index] = level.reliable ? 2 : 1;
      }
      added = true;
    });
  }
  const apply = (profile: number[]) => {
    for (let i = 0; i <= n; i++) {
      p.setY(i * 2, profile[i] / 69);
      p.setY(i * 2 + 1, profile[i] / 69);
    }
    data.boreBase = Float32Array.from(profile);
    return true;
  };
  // A journey may turn off before entering the matching tunnel.
  // Keep its original grade outside any verified bridge and its joins.
  if (!added) {
    if (!newSurvey || !state.guides || !data.initialDeck) return false;
    const levels = Array.from(
      { length: n + 1 },
      (_, i) => data.boreBase?.[i] ?? data.initialDeck(i / n) * 69,
    );
    let used = false;
    for (const guide of state.guides)
      if (guide(p.array, levels, step, marks)) used = true;
    return used && apply(levels);
  }

  // Rebuild the terrain envelope *after* taking the mountain out of the
  // raw field. The unmodified envelope can extend well outside the portals.
  const raw = Array.from<number>(data.relief);
  for (const [i, h] of marks) raw[i] = h / 69;
  const y = smoothProfile(raw, step).map((v) => v * 69);
  for (const [i, h] of marks) y[i] = h;
  const positions = Array.from(marks.keys()).sort((a, b) => a - b);
  const a = positions[0],
    b = positions[positions.length - 1];
  const proposals = new Map<number, { sum: number; weight: number }>();
  const ramp = (i: number, sign: number) => {
    if (marks.has(i + sign) || !marks.has(i - sign)) return;
    const start = y[i],
      slope = (start - y[i - sign]) / step;
    const delta = Math.abs(start - data.relief[i] * 69);
    const span =
      data.boreFit[i] === 2 && start > 0
        ? T.MathUtils.clamp(30 + delta * 10, 52, 520)
        : T.MathUtils.clamp(48 + delta * 18, 58, 520);
    const tangent = approaches.get(i) ?? 0;
    for (let k = 1; k * step < span; k++) {
      const j = i + sign * k;
      if (j < 0 || j > n || marks.has(j)) break;
      const m = k * step;
      const weight =
        1 - T.MathUtils.smoothstep(m, Math.min(12, span * 0.15), span);
      // Continue the tangent at the portal, tapering its influence with
      // distance. Unrelated neighbouring approaches share the available space.
      const q = proposals.get(j) ?? { sum: 0, weight: 0 };
      // The exterior DEM stations lie 10 to 33 m beyond the mouth.
      // Carry their tangent over that region, not all the way up a hill.
      const turn = m < 18 ? (m * m) / 36 : m - 9;
      const extra = m - turn;
      const predicted = start + extra * slope + Math.min(45, turn) * tangent;
      q.sum += weight * (predicted - y[j]);
      q.weight += weight;
      proposals.set(j, q);
    }
  };
  for (const i of positions) {
    ramp(i, -1);
    ramp(i, 1);
  }
  for (const [i, q] of proposals) y[i] += q.sum / Math.max(1, q.weight);
  // A grade bound can outlive the approach taper on long downhill runs.
  // Track the part of the profile it actually changes, in either direction.
  const limited = new Uint8Array(n + 1);
  for (const sign of [1, -1]) {
    let gap = 0;
    for (let i = sign === 1 ? a + 1 : b - 1; i >= 0 && i <= n; i += sign) {
      if (marks.has(i)) {
        gap = 0;
        continue;
      }
      const cap = step * (0.087 + 0.058 * T.MathUtils.smoothstep(gap, 35, 140));
      const h = y[i - sign];
      const clipped = T.MathUtils.clamp(y[i], h - cap, h + cap);
      if (Math.abs(clipped - y[i]) > 1e-6) limited[i] = 1;
      y[i] = clipped;
      gap += step;
    }
  }
  // Soften joins where the envelope becomes active. Never move the
  // assessed cross sections, and never refilter the rest of the island.
  const copy = y.slice();
  for (let i = 0; i <= n; i++) {
    if (marks.has(i) || i < 2 || i + 2 > n) continue;
    if (proposals.has(i) || limited[i] || limited[i - 1] || limited[i + 1])
      y[i] =
        (copy[i - 2] +
          2 * copy[i - 1] +
          3 * copy[i] +
          2 * copy[i + 1] +
          copy[i + 2]) /
        9;
  }
  // Two nearby tunnels may share an open approach in a deep valley.
  // Blend their tangents as one vertical alignment, not two independent
  // ramps returning to the valley bottom and abruptly meeting there.
  for (let j = 1; j < positions.length; j++) {
    const l = positions[j - 1],
      r = positions[j],
      length = step * (r - l);
    if (
      r === l + 1 ||
      length < 12 ||
      length > 400 ||
      !marks.has(l - 1) ||
      !marks.has(r + 1)
    )
      continue;
    const x = (i: number) => p.getX(i * 2) + p.getX(i * 2 + 1),
      z = (i: number) => p.getZ(i * 2) + p.getZ(i * 2 + 1);
    if (Math.hypot(x(l) - x(r), z(l) - z(r)) * 34.5 < length * 0.87) continue;
    const begin = (y[l] - y[l - 1]) / step,
      end = (y[r + 1] - y[r]) / step;
    // Integrate two linear changes in slope, one at either portal.
    const ease = Math.min(48, length * 0.26);
    const middle = (y[r] - y[l] - 0.5 * (begin + end) * ease) / (length - ease);
    if (Math.abs(middle) > 0.125) continue;
    for (let i = l + 1; i < r; i++) {
      const d = (i - l) * step,
        rest = length - d;
      y[i] =
        d < ease
          ? y[l] + d * (begin + (0.5 * (middle - begin) * d) / ease)
          : rest < ease
            ? y[r] - rest * (end + (0.5 * (middle - end) * rest) / ease)
            : y[l] + middle * d + 0.5 * ease * (begin - middle);
    }
  }
  if (data.terrainShift) {
    // Fit the road morphology on the completed approaches. Applying a
    // correction before the outward grade limiter would discard most
    // of its slope on long descents.
    const delta: Float64Array = data.terrainShift;
    const guided = smoothProfile(
      y.map((h, i) => {
        if (!field || !delta[i]) return (h + delta[i]) / 69;
        // h1 compared its control against the envelope before the bore
        // was cut. Do not apply that mountain's artificial residual
        // again to the rebuilt approach on the shared ground.
        const x = (p.getX(i * 2) + p.getX(i * 2 + 1)) * 0.5;
        const z = (p.getZ(i * 2) + p.getZ(i * 2 + 1)) * 0.5;
        const drift =
          (data.initialDeck(i / n) - data.relief[i]) * 69 - delta[i];
        const retain =
          1 -
          field.weight(x, z) * T.MathUtils.smoothstep(Math.abs(drift), 4, 14);
        return (h + delta[i] * retain) / 69;
      }),
      step,
    );
    for (let i = 0; i <= n; i++) if (!marks.has(i)) y[i] = guided[i] * 69;
  }
  limitBoreApproaches(p.array, y, step, marks);
  if (field && state.guides)
    for (const guide of state.guides) guide(p.array, y, step, marks);
  return apply(y);
}
