import type { Link } from "./network.ts";
import { UNPAVED, laneCount, SIDEWALK } from "../street-profile.ts";

// Buildings on *both* sides can disambiguate an offset, estimated
// service road. Project just their nearby walls onto its local frame.
// No graph point or matched route is moved.
type Wall = { s: number; t: number; u: number; v: number };
export type Fronts = Map<Link, Wall[]>;
export function narrow(e: Link) {
  return (
    e.kind >= 3 &&
    e.kind <= 5 &&
    e.width <= 5 &&
    e.metres >= 14 &&
    e.metres < 96 &&
    e.a.links.length > 1 &&
    e.b.links.length > 1 &&
    !e.fill &&
    !(e.bits & (UNPAVED | SIDEWALK)) &&
    !laneCount(e.bits) &&
    (!e.detail?.rank || e.detail.rank === 3)
  );
}
export function front(
  map: Fronts,
  e: Link,
  s: number,
  t: number,
  u: number,
  v: number,
) {
  if (Math.min(u, u + v) > 4.65 || Math.max(u, u + v) < -4.65) return;
  let list = map.get(e);
  if (!list) map.set(e, (list = []));
  list.push({ s, t, u, v });
}
export function passage(e: Link, walls: Wall[] | undefined, span = e.width) {
  if (
    !walls ||
    !walls.some(
      ({ u, v, t }) =>
        Math.min(Math.abs(u), Math.abs(u + v)) < span * 0.5 - 0.06 &&
        Math.abs(v) < 0.25 * Math.abs(t),
    )
  )
    return;
  const n = Math.ceil(e.metres / 1.22);
  const step = e.metres / n;
  const left = new Float64Array(n + 1).fill(Infinity),
    right = left.slice();
  const good = new Uint8Array(n + 1);
  for (const { s, t, u, v } of walls) {
    const lo = Math.max(0, Math.ceil(Math.min(s, s + t) / step - 0.5)),
      hi = Math.min(n, Math.floor(Math.max(s, s + t) / step + 0.5));
    for (let i = lo; i <= hi; i++) {
      const x = i * step;
      const a = t ? Math.max(0, Math.min(1, (x - step * 0.5 - s) / t)) : 0;
      const b = t ? Math.max(0, Math.min(1, (x + step * 0.5 - s) / t)) : 1;
      const l = u + v * a,
        r = u + v * b;
      if (l * r <= 0) {
        left[i] = right[i] = 0;
        continue;
      }
      const side = l > 0 ? left : right;
      const bit = l > 0 ? 1 : 2;
      const gap = Math.min(Math.abs(l), Math.abs(r));
      if (gap >= side[i]) continue;
      side[i] = gap;
      good[i] &= ~bit;
      if (Math.abs(v) <= 0.21 * Math.abs(t)) good[i] |= bit;
    }
  }
  if (span > 3.05 && e.metres > 52) {
    const cuts = taper(left, right, good, step, span);
    if (cuts) return { trim: true, at: sample(cuts, step, 1) };
    return;
  }
  // Keep a single signed corridor, at least three adjacent sections
  // with consistent offsets and a believable gap. A solitary corner,
  // a single wall or a gap narrower than the road is not a new axis.
  const limit = 1.08,
    half = span / 2;
  const fit = new Float64Array(n + 1);
  let sign = 0;
  for (let i = 1; i < n; i++) {
    if (good[i] !== 3) continue;
    const width = left[i] + right[i],
      d = (left[i] - right[i]) / 2;
    if (
      width < span + 0.12 ||
      width > span + 3.1 ||
      Math.abs(d) > 1.81 ||
      Math.abs(d) < 0.16
    )
      continue;
    if (Math.min(left[i], right[i]) >= half + 0.28) continue;
    fit[i] = d;
  }
  const estimate = new Float64Array(n + 1);
  for (let i = 1; i < n; ) {
    if (!fit[i]) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < n && fit[j] * fit[i] > 0 && Math.abs(fit[j] - fit[j - 1]) < 0.29)
      j++;
    if (j - i >= 3) {
      if (sign && sign * fit[i] < 0) return;
      sign = Math.sign(fit[i]);
      for (let k = i; k < j; k++)
        estimate[k] = Math.min(
          limit,
          Math.abs(fit[k]),
          half + 0.235 - Math.min(left[k], right[k]),
        );
    }
    i = j;
  }
  if (!sign) return;
  const near = sign > 0 ? right : left;
  if (!estimate.some((d, i) => d && near[i] < half - 0.06)) return;
  const anchor = estimate.slice();
  for (let i = 1; i < n; i++) {
    if (!anchor[i]) continue;
    for (const dir of [-1, 1])
      for (
        let k = i + dir;
        k > 0 && k < n && Math.abs(k - i) * step <= 10.5;
        k += dir
      ) {
        if (
          !(good[k] & (sign > 0 ? 2 : 1)) ||
          Math.abs(near[k] - near[k - dir]) > 0.3
        )
          break;
        estimate[k] = Math.max(
          estimate[k],
          Math.min(limit, half + 0.17 - near[k]),
        );
      }
  }
  // Carry the correction to the end of the conflicting wall and ease
  // back to the unchanged joins. Never pinch the opposite frontage.
  const other = sign > 0 ? left : right;
  for (let i = 0; i <= n; i++) {
    const gap = other[i] - half - 0.04;
    estimate[i] = Math.max(
      0,
      Math.min(gap, estimate[i], (Math.min(i, n - i) * step - 0.32) * 0.275),
    );
  }
  for (const d of [1, -1]) {
    for (let i = d === 1 ? 1 : n - 1; i > 0 && i < n; i += d) {
      const edge = Math.max(
        0,
        Math.min(
          other[i] - half - 0.04,
          (Math.min(i, n - i) * step - 0.32) * 0.275,
        ),
      );
      estimate[i] = Math.max(
        estimate[i],
        Math.min(edge, estimate[i - d] - 0.087 * step),
      );
    }
  }
  for (const d of [1, -1])
    for (let i = d === 1 ? 1 : n - 1; i > 0 && i < n; i += d)
      estimate[i] = Math.min(estimate[i], estimate[i - d] + 0.275 * step);
  if (Math.max(...estimate) < 0.15) return;
  return { trim: false, at: sample(estimate, step, sign) };
}
function sample(estimate: Float64Array, step: number, sign: number) {
  const n = estimate.length - 1;
  return (m: number) => {
    const i = Math.floor(m / step);
    if (i < 0 || i >= n) return 0;
    return (
      sign * (estimate[i] + (m / step - i) * (estimate[i + 1] - estimate[i]))
    );
  };
}

// One long approach can pass several different blocks. A single
// protrusion must not narrow the entire link. Require both sides
// nearby and a persistent intrusion, then grade only the local width.
function taper(
  left: Float64Array,
  right: Float64Array,
  good: Uint8Array,
  step: number,
  span: number,
) {
  const n = left.length - 1;
  const half = span * 0.5;
  const cut = new Float64Array(n + 1);
  let changed = false;
  for (const [near, far, bit] of [
    [left, right, 1],
    [right, left, 2],
  ] as const) {
    for (let i = 1; i < n; ) {
      if (!(good[i] & bit) || near[i] >= half + 0.09 || near[i] < 0.72) {
        i++;
        continue;
      }
      let j = i,
        depth = -Infinity;
      while (
        j < n &&
        good[j] & bit &&
        near[j] < half + 0.09 &&
        near[j] >= 0.72
      ) {
        depth = Math.max(depth, half - near[j]);
        j++;
      }
      if ((j - i) * step >= 4.2 && depth > 0.14) {
        let support = 0;
        const reach = Math.ceil(13 / step);
        for (let k = Math.max(1, i - reach); k < Math.min(n, j + reach); k++)
          if (good[k] & (3 - bit) && far[k] > 0.72 && far[k] < half + 0.85)
            support++;
        if (support * step >= 3.5) {
          changed = true;
          for (let k = i; k < j; k++)
            cut[k] = Math.max(
              cut[k],
              Math.min(half - 1.5, half + 0.105 - near[k]),
            );
        }
      }
      i = j;
    }
  }
  if (!changed) return;
  for (const dir of [1, -1])
    for (let i = dir === 1 ? 1 : n - 1; i > 0 && i < n; i += dir)
      cut[i] = Math.max(cut[i], cut[i - dir] - 0.125 * step);
  for (let i = 1; i < n; i++)
    cut[i] = Math.min(
      cut[i],
      Math.max(0, (Math.min(i, n - i) * step - 1.2) * 0.16),
    );
  return cut;
}
