import type { BufferGeometry } from "three";
import { BRIDGE } from "../street-profile.ts";
import type { Station } from "./openings.ts";
import { changedDeck } from "./grades.ts";

type Crossing = {
  index: number;
  x: number;
  z: number;
  sign: number;
  span: number;
};
type Field = {
  peaks: Map<number, { y: number; span: number }>;
  applied: Map<number, { base: number; y: number }>;
  revision: number;
};
const fields = new WeakMap<BufferGeometry, Field>();

// The island height field follows the ground, not the top of a flyover.
// Raising only the *other* road gives a different answer on the return
// journey and can put surface streets below sea level. First fit a rounded
// crest on the travelled bridge. Only the residual affects the lower road.
// Index ties to the whole journey so a seek never shortens an approach.
export function liftApproaches(
  g: BufferGeometry,
  step: number,
  crossings: Crossing[],
  samples: Station[],
  height: (x: number, z: number) => number,
) {
  const data = g.userData;
  if (!data.initialDeck || step <= 0) return;
  const revision = data.gradeRevision ?? 0;
  let field = fields.get(g);
  if (!field) {
    if (!crossings.some((q) => q.sign < 0)) return;
    field = { peaks: new Map(), applied: new Map(), revision };
    fields.set(g, field);
  }
  let dirty = field.revision !== revision;
  field.revision = revision;
  const { peaks, applied } = field;
  for (const q of crossings) {
    if (q.sign >= 0) continue;
    const y = height(q.x, q.z) * 69 + 6.79;
    const last = peaks.get(q.index);
    if (last && y <= last.y && q.span <= last.span) continue;
    peaks.set(q.index, {
      y: Math.max(y, last?.y ?? -Infinity),
      span: Math.max(q.span, last?.span ?? 0),
    });
    dirty = true;
  }
  // Keep a continuous viaduct above ground between its crossings.
  // Sample at fixed route stations only on the same uninterrupted tagged
  // bridge as a measured crossing. A single bridge bit is not evidence of
  // a viaduct. End these constraints at a tunnel or a registered profile.
  const active = (s: Station) =>
    !!(s.bits & BRIDGE) && !s.span && (s.link?.kind ?? 0) < 10;
  const every = Math.max(1, Math.floor(18 / step));
  for (let i = 0; i < samples.length; ) {
    if (!active(samples[i])) {
      i++;
      continue;
    }
    const a = i;
    let on = false;
    while (i < samples.length && active(samples[i])) {
      if (peaks.has(samples[i].index)) on = true;
      i++;
    }
    if (!on || (i - 1 - a) * step < 64) continue;
    for (let k = a; k < i; k++) {
      const s = samples[k];
      if (s.index % every !== 0 || peaks.has(s.index)) continue;
      peaks.set(s.index, { y: height(s.x, s.z) * 69 + 6.69, span: 3 });
      dirty = true;
    }
  }
  if (!dirty) return;
  const p = g.attributes.position;
  const n = p.count / 2 - 1;
  const changed = new Map<number, number>();
  for (const [index, { span, y }] of peaks) {
    const d = Math.ceil((span + 164) / step);
    for (let i = Math.max(0, index - d); i <= Math.min(n, index + d); i++) {
      const m = Math.max(0, Math.abs(i - index) * step - span);
      // Vertical curve into a 7.8% ramp. Do not extend a filled
      // embankment across an unrelated valley or a mapped bore.
      const ramp = m < 24 ? (m * m) / 48 : m - 12;
      const h = y - 0.078 * ramp;
      if (h > (changed.get(i) ?? -Infinity)) changed.set(i, h);
    }
  }
  // A 27 m triangular filter limits changes in pitch to a fraction of
  // the nominal 7.8% ramp grade at the 1.5 m sample spacing.
  const radius = Math.ceil(27 / step);
  // Include the zero-lift fringe in the write range too. Otherwise the
  // first filtered point on a rising base jumps ahead by several steps.
  for (const i of Array.from(changed.keys())) {
    for (const dir of [1, -1]) {
      if (changed.has(i + dir)) continue;
      for (let j = 1; j <= radius; j++) {
        const k = i + dir * j;
        if (k < 0 || k > n || changed.has(k)) break;
        changed.set(k, -Infinity);
      }
    }
  }
  const keys = Array.from(changed.keys()).sort((a, b) => a - b);
  const base = new Map<number, number>();
  const limit = new Map<number, number>();
  // Keep registered bridge and tunnel profiles and their end slopes
  // authoritative. A late tile may change them after the first fit.
  const locked = new Set<number>();
  for (const i of keys) {
    const v = p.getY(2 * i);
    const prev = applied.get(i);
    const h = v === prev?.y ? prev.base : v * 69;
    base.set(i, h);
    const initial = data.boreBase?.[i] ?? data.initialDeck(i / n) * 69;
    const fixed = data.boreFit?.[i] || Math.abs(h - initial) > 0.002;
    if (fixed) locked.add(i);
    limit.set(i, Math.min(h + 7.15, changed.get(i)!));
  }
  for (const i of locked) {
    for (let j = i - radius - 1; j <= i + radius + 1; j++)
      if (base.has(j)) limit.set(j, base.get(j)!);
  }
  // A raised interval cannot change the tangent outside the fit.
  const edge = (i: number) =>
    i < 0 || i > n ? Infinity : (limit.get(i) ?? p.getY(2 * i) * 69);
  for (const sign of [1, -1]) {
    for (const i of keys)
      limit.set(
        i,
        Math.max(
          base.get(i)!,
          Math.min(limit.get(i)!, edge(i - sign) + 0.112 * step),
        ),
      );
    keys.reverse();
  }
  let lo = n,
    hi = 0;
  for (const i of keys) {
    const h = base.get(i)!;
    // Filter the *lift*, including its two zero ends. Dropping a
    // filtered value back to the base abruptly at a portal creates
    // an artificial >20 percentage point change of slope.
    let sum = 0;
    for (let j = -radius; j <= radius; j++) {
      const k = Math.min(n, Math.max(0, i + j));
      if (base.has(k))
        sum += (radius + 1 - Math.abs(j)) * (limit.get(k)! - base.get(k)!);
    }
    const y = h + sum / (radius + 1) ** 2;
    if (y === h && !applied.has(i)) continue;
    const value = Math.fround(y / 69);
    if (p.getY(2 * i) !== value) {
      p.setY(2 * i, value);
      p.setY(2 * i + 1, value);
      lo = Math.min(lo, i);
      hi = Math.max(hi, i);
    }
    applied.set(i, { base: h, y: value });
  }
  if (lo <= hi) changedDeck(g, lo, hi);
}
