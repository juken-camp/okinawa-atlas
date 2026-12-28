import {
  BRIDGE,
  NO_WALK,
  ONE_WAY,
  SIDEWALK,
  UNPAVED,
  laneCount,
} from "../street-profile.ts";
import type { Graph } from "./network.ts";
import type { Station } from "./openings.ts";
import type { wallLimits } from "./facades.ts";
import { ROAD_CLASS, LANE_COUNT } from "./width.ts";

function ordinary(s: Station, src: Uint8Array) {
  const kind = s.link?.kind;
  return (
    !!kind &&
    kind >= 6 &&
    kind <= 8 &&
    !s.link?.detail?.layer &&
    !(src[s.index] & ~(ROAD_CLASS | LANE_COUNT)) &&
    !(s.bits & (BRIDGE | ONE_WAY | UNPAVED | NO_WALK | SIDEWALK)) &&
    !s.span &&
    s.width >= 5.4
  );
}

function clear(s: Station, graph: Graph, side: number, extent: number) {
  for (const [e, d] of graph.parallels(s, s.nx, s.nz, 10)) {
    if (e === s.link || e.kind > 9 || e.detail?.layer || e.bits & BRIDGE)
      continue;
    if (d * side > 1.15 && d * side - e.width * 0.5 < extent + 0.1)
      return false;
  }
  return true;
}

// Only short gaps in the *outside edge*. Retain the observed side bits,
// materials and the actual walking trace, even when coverage is patchy.
export function connectMargins(
  samples: Station[],
  graph: Graph,
  src: Uint8Array,
  basis: Uint8Array,
  ambiguous: Uint8Array,
  clipped: Uint8Array,
  step: number,
) {
  const n = samples.length,
    active = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    if (ordinary(s, src) && laneCount(s.bits) === 2) active[i] = 1;
  }
  const aligned = (i: number, j: number) => {
    const a = samples[i],
      b = samples[j];
    return (
      active[j] &&
      a.link?.kind === b.link?.kind &&
      Math.abs(a.width - b.width) < 0.65 &&
      a.dx * b.dx + a.dz * b.dz > 0.94
    );
  };
  const cover = new Uint8Array(n);
  let changed = 0;
  for (const side of [1, -1]) {
    const bit = side > 0 ? 2 : 1;
    const lip = side > 0 ? "vergeL" : "vergeR";
    let last = -1;
    for (let i = 0; i < n; i++) {
      if (!active[i] || ambiguous[i] & bit) {
        last = -1;
        continue;
      }
      if (last >= 0 && !aligned(last, i)) last = -1;
      const s = samples[i];
      if (!(basis[s.index] & bit)) continue;
      cover[i] |= bit;
      if (last >= 0 && i > last + 1 && (i - last) * step <= 27) {
        const a = samples[last],
          u = a[lip],
          v = s[lip];
        if (Math.abs(u - v) < 1.12) {
          let ok = true;
          for (let j = last + 1; j < i; j++) {
            if (
              !clear(
                samples[j],
                graph,
                side,
                0.5 * samples[j].width + Math.max(u, v),
              )
            ) {
              ok = false;
              break;
            }
          }
          if (ok)
            for (let j = last + 1; j < i; j++) {
              const q = samples[j];
              q[lip] = u + ((v - u) * (j - last)) / (i - last);
              cover[j] |= bit;
              changed++;
            }
        }
      }
      last = i;
    }
  }
  // Only a persistent run of one mapped side, with no evidence of a
  // second one, supports asymmetry. Avoid changing sides at each gap.
  const radius = Math.ceil(23 / step);
  const stable = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const s = samples[i],
      bit = cover[i];
    if (bit !== 1 && bit !== 2) continue;
    let support = 0,
      continuation = 0,
      both = false;
    for (
      let j = Math.max(0, i - radius);
      j <= Math.min(n - 1, i + radius);
      j++
    ) {
      if (!aligned(i, j)) continue;
      if ((cover[j] | ambiguous[j] | clipped[j]) & (3 ^ bit)) both = true;
      if (basis[samples[j].index] & bit) support++;
      else if (clipped[j] & bit) continuation++;
    }
    if (both) continue;
    const axis = bit === 1 ? s.walkR : s.walkL;
    const outer =
      (axis ?? s.width * 0.5 + s[bit === 1 ? "vergeR" : "vergeL"] - 1.16) >
      7.35;
    if (
      support * step < 18 &&
      !(outer && support >= 4 && (support + continuation) * step >= 18)
    )
      continue;
    stable[i] = bit;
    // A footway at the far edge of the drawing band says very little
    // about the opposite side of a wide street.
    if (outer) continue;
    const lip = bit === 1 ? "vergeL" : "vergeR";
    s[lip] = Math.min(s[lip], 0.71);
    changed++;
  }
  // Taper the estimated setback at the end of a sustained run instead
  // of producing a notch at a crossing, a tile seam or a bridge joint.
  // Blend overlapping proposals once, independent of travel direction.
  if (!stable.some(Boolean)) return changed;
  const delta = { vergeR: new Float32Array(n), vergeL: new Float32Array(n) };
  const total = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const bit = stable[i];
    if (!bit || !(basis[samples[i].index] & bit)) continue;
    const s = samples[i];
    const lip = bit === 1 ? "vergeR" : "vergeL";
    const other = bit === 1 ? "vergeL" : "vergeR";
    for (const dir of [1, -1]) {
      if (cover[i + dir] & bit) continue;
      let fades = 0;
      for (
        let j = i + dir;
        j >= 0 && j < n && Math.abs(j - i) * step < 42;
        j += dir
      ) {
        if (!aligned(i, j) || cover[j] || ambiguous[j]) break;
        const q = samples[j];
        if (
          s[lip] < q[lip] ||
          !clear(q, graph, bit === 1 ? -1 : 1, s.width * 0.5 + s[lip])
        )
          break;
        if (!(clipped[j] & bit) || s.width * 0.5 + s[lip] < 7.75) fades += step;
        const u = Math.min(
          1,
          Math.max(fades / 39, (Math.abs(j - i) * step - 26) / 16),
        );
        if (u === 1) break;
        const weight = 1 - u * u * (3 - 2 * u);
        delta[lip][j] += weight * (s[lip] - q[lip]);
        delta[other][j] += weight * Math.min(0, s[other] - q[other]);
        total[j] += weight;
      }
    }
  }
  for (let i = 0; i < n; i++) {
    if (!total[i]) continue;
    const weight = 1 / Math.max(1, total[i]);
    samples[i].vergeL += delta.vergeL[i] * weight;
    samples[i].vergeR += delta.vergeR[i] * weight;
    changed++;
  }
  return changed;
}

// A modest unspecialised shoulder on otherwise unclassified through
// sections. Nearby facades and mapped entrances constrain the block, not
// only a single cross section. Apply after the eye position is fixed.
export function openMargins(
  samples: Station[],
  graph: Graph,
  src: Uint8Array,
  basis: Uint8Array,
  limits: ReturnType<typeof wallLimits>,
  step: number,
) {
  const n = samples.length;
  const room = new Float32Array(n);
  let changed = 0;
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    if (
      !ordinary(s, src) ||
      basis[s.index] ||
      s.narrowed ||
      s.apron !== undefined ||
      s.median ||
      s.pavedGap
    )
      continue;
    // With an actual lane count, the base class estimate already
    // includes the wider margin. Don't stack two estimates.
    if (laneCount(s.bits)) continue;
    if (
      limits &&
      Math.min(limits.left[i], limits.right[i]) < s.width * 0.5 + 2.25
    )
      continue;
    room[i] = 1;
  }
  // Setbacks around a house or a bend tend to affect the
  // whole frontage. Do not bulge out into individual driveways.
  for (let i = 1; i < n; i++)
    room[i] = Math.min(room[i], room[i - 1] + step / 32);
  for (let i = n - 2; i >= 0; i--)
    room[i] = Math.min(room[i], room[i + 1] + step / 32);
  const extra = new Float32Array(n);
  for (const side of [1, -1]) {
    const key = side > 0 ? "vergeL" : "vergeR";
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      extra[i] = 0;
      if (room[i] <= 0.36 || s[key] >= 1.25) continue;
      if (!clear(s, graph, side, s.width * 0.5 + 1.25)) continue;
      extra[i] = (1.25 - s[key]) * Math.min(1, (room[i] - 0.36) / 0.64);
    }
    const rate = step * 0.08;
    for (let i = 1; i < n; i++)
      extra[i] = Math.min(extra[i], extra[i - 1] + rate);
    for (let i = n - 2; i >= 0; i--)
      extra[i] = Math.min(extra[i], extra[i + 1] + rate);
    for (let i = 0; i < n; i++)
      if (extra[i] > 0.001) {
        samples[i][key] += extra[i];
        changed++;
      }
  }
  return changed;
}
