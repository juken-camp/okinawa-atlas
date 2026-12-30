import { distanceSquared, type Graph, type Link } from "./network.ts";
import { BRIDGE, UNPAVED, SIDEWALK } from "../street-profile.ts";
import { FREE, FIXED } from "./branch-grades.ts";

type Project = (
  x: number,
  z: number,
  e: Link,
  supported?: Set<Link>,
) => { y: number; gap: number; pin?: number };
type Height = (x: number, z: number) => number;

// On a short two-cell turn the plane of the far junction can extend up
// to the through road's edge. Keep the shoulder under the through road
// even when the next junction moves the centre pair after subdivision.
// Only a supported high bank needs its own transition beyond that pair.
export function shortTurn(
  e: Link,
  active: Set<Link | undefined>,
  project: Project,
  height: Height,
  graph: Graph,
  paths?: Graph,
  sea?: Height,
) {
  if (
    e.kind > 4 ||
    e.bits & SIDEWALK ||
    e.width > 4.1 ||
    e.width < 2.65 ||
    e.metres < 10 ||
    e.metres > 14.4 ||
    active.has(e)
  )
    return;
  const { a, b } = e;
  const plain = (q: Link) =>
    !q.structure &&
    !q.fill &&
    !q.detail?.layer &&
    !q.detail?.foot &&
    !(q.bits & (BRIDGE | UNPAVED)) &&
    q.kind <= 9;
  if (
    a.links.length !== 3 ||
    b.links.length !== 3 ||
    !a.links.every(plain) ||
    !b.links.every(plain)
  )
    return;
  const n = a.links.filter((q) => active.has(q)).length,
    m = b.links.filter((q) => active.has(q)).length;
  if (n + m !== 2 || n === m) return;
  const start = n ? a : b,
    end = n ? b : a,
    sign = n ? 1 : -1;
  let width = 0;
  for (const arm of end.links) {
    if (arm === e) continue;
    // The receiving arms must turn away from the new interior pair.
    const facing =
      (arm.dx * e.dx + arm.dz * e.dz) * (arm.a === end ? 1 : -1) * sign;
    if (arm.width > 4.1 || facing < 0) return;
    const radius = arm.width * 0.5 * Math.abs(arm.dx * e.dz - arm.dz * e.dx);
    width = Math.max(
      width,
      radius + Math.min(0.38, arm.metres * 0.18) * facing,
    );
  }
  // A rejected probe must not mark a branch for support.
  const carried = new Set<Link>();
  function at(u: number, d: number) {
    const x = start.x + (e.dx * u * sign + (e.dz * d * e.width) / 2) / 69;
    const z = start.z + (e.dz * u * sign - (e.dx * d * e.width) / 2) / 69;
    const row = project(x, z, e, carried);
    return { ...row, x, z };
  }
  const startA = at(0, -1),
    startB = at(0, 1);
  // Match the minimum spread that can seed a junction fit in
  // easeBranches. Exclude flat neighbourhoods before any extra probes.
  const rise = Math.abs(startA.y - startB.y) * 69;
  const roll = rise / e.width;
  if (
    startA.pin !== FIXED ||
    startB.pin !== FIXED ||
    !(rise > 0.135 && roll < 0.172)
  )
    return;
  // Keep the far junction in one plane through every intersecting tip.
  const far = e.metres - (width + 0.14);
  // Locate the last full cross section seated just beyond the through
  // road. Allow two regular cells without another adaptive midpoint.
  let lo = 0,
    hi = Math.min(8, far - 2);
  for (let i = 0; i < 8; i++) {
    const mid = (lo + hi) / 2;
    if (Math.max(at(mid, -1).gap, at(mid, 1).gap) < 0.18) lo = mid;
    else hi = mid;
  }
  if (lo < 2 || far - lo < 4 || far - lo > 7.2) return;
  // On a moderate grade in a cut, keep the old midpoint and insert
  // only the locked pair at the shoulder. Leave at least 1.35 m of
  // clear strip before the uncontrolled part of the junction.
  const cut = roll <= 0.08;
  const mid = cut ? e.metres / 2 : (lo + far) / 2;
  if (cut && mid - lo < 1.35) return;
  for (const d of [-1, 1]) {
    const p = at(lo, d),
      q = at(mid, d),
      r = at(far, d);
    if (
      p.pin !== FIXED ||
      q.pin !== FREE ||
      (cut && q.gap < 1.35) ||
      r.pin !== FREE ||
      p.gap < 0.035 ||
      p.gap > 0.22
    )
      return;
    for (const row of [p, q, r]) {
      const raw = height(row.x, row.z) * 69,
        drop = row.y * 69 - raw;
      if (
        !(
          raw > 10 &&
          (cut ? drop > -4 && drop < -0.25 : drop > 4 && drop < 7) &&
          (sea?.(row.x, row.z) ?? -Infinity) < -6
        )
      )
        return;
    }
  }
  if (cut ? carried.has(e) : !carried.has(e)) return;
  const center = at((lo + far) / 2, 0);
  if (center.pin !== FREE) return;
  carried.clear();
  graph.nearby(center, carried);
  paths?.nearby(center, carried);
  const radius = Math.hypot((far - lo) * 0.5, e.width * 0.5) + 0.45;
  for (const other of carried) {
    if (a.links.includes(other) || b.links.includes(other)) continue;
    if (
      distanceSquared(center.x, center.z, other) <
      (radius + other.width * 0.5) ** 2
    )
      return;
  }
  // Degree-three mouths use the same 38 cm tip extension in join().
  const marks = [
    0,
    ...(cut ? [lo, mid] : [lo, mid, far]).map(
      (d) => (d + 0.38) / (e.metres + 0.76),
    ),
    1,
  ];
  return {
    marks: n ? marks : marks.reverse().map((t) => 1 - t),
    start: !!n,
    cut,
  };
}

// The locked through-road edge and the far junction are unchanged.
// Retain support above the original ground and never lift either corner.
export function easeTurns(
  p: number[],
  state: number[],
  turns: number[],
  height: Height,
) {
  for (let j = 0; j < turns.length; j += 3) {
    const a = turns[j],
      i = turns[j + 1],
      b = turns[j + 2];
    const y = (k: number) => p[k * 3 + 1];
    const raw = (v: number) => height(p[3 * v], p[3 * v + 2]);
    const drop = (k: number) => y(i + k) - (y(a + k) + y(b + k)) * 0.5;
    const safe = (k: number) => {
      const d = drop(k),
        v = i + k;
      return (
        state[v] === FREE &&
        d >= 0 &&
        d < 0.6 / 69 &&
        y(v) - d > raw(v) + 0.8 / 69 &&
        y(a + k) > raw(a + k) + 0.8 / 69 &&
        y(b + k) > raw(b + k) + 0.8 / 69
      );
    };
    if (!safe(0) || !safe(1)) continue;
    p[i * 3 + 1] -= drop(0);
    p[i * 3 + 4] -= drop(1);
  }
}
