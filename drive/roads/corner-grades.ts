// Grade is rise divided by the *altitude of a triangle in plan*, which
// can be much shorter than the centre-line interval on the inside of a bend.
// For each pair of faces keep the more restrictive height difference.
// Both sides of a cross-section must remain at the same elevation.
export function maxGradeStep(
  points: ArrayLike<number>,
  step: number,
  i: number,
) {
  function distance(i: number, j: number, k: number) {
    const x = Math.fround(points[i]),
      z = Math.fround(points[i + 2]);
    const dx = Math.fround(points[j]) - x,
      dz = Math.fround(points[j + 2]) - z;
    return (
      Math.abs(
        dx * (Math.fround(points[k + 2]) - z) -
          dz * (Math.fround(points[k]) - x),
      ) / (Math.hypot(dx, dz) || 1)
    );
  }
  const a = 6 * (i - 1);
  const d = Math.min(distance(a, a + 3, a + 6), distance(a + 6, a + 9, a + 3));
  return Math.min((step * 0.145) / 69, d * 0.172);
}

export function cornerGrades(
  points: ArrayLike<number>,
  profile: number[],
  step: number,
) {
  const n = profile.length,
    spacing = new Float64Array(n);
  let bounded = false;
  for (let i = 1; i < n; i++) {
    const cap = (spacing[i] = maxGradeStep(points, step, i));
    if (Math.abs(profile[i] - profile[i - 1]) > cap + 1e-7) bounded = true;
  }
  if (!bounded) return easeCrests(profile, spacing, step);
  // Round off the transition, including the approach from the other side.
  const change = (step * 0.024) / 69;
  for (let i = 2; i < n; i++)
    spacing[i] = Math.min(spacing[i], spacing[i - 1] + change);
  for (let i = n - 2; i > 0; i--)
    spacing[i] = Math.min(spacing[i], spacing[i + 1] + change);
  const upper = profile.slice(),
    lower = profile.slice();
  for (const sign of [1, -1]) {
    for (let i = sign === 1 ? 1 : n - 2; i >= 0 && i < n; i += sign) {
      const j = i - sign,
        allowed = spacing[Math.max(i, j)];
      upper[i] = Math.max(upper[i], upper[j] - allowed);
      lower[i] = Math.min(lower[i], lower[j] + allowed);
    }
  }
  return easeCrests(
    upper.map((h, i) => (h + lower[i]) * 0.5),
    spacing,
    step,
  );
}

// Two legal slopes can still make a sharp cusp. Project only such
// outliers towards the chord between their neighbours, respecting
// both adjacent triangle limits. Never change either endpoint.
export function easeCrests(
  profile: number[],
  spacing: ArrayLike<number>,
  step: number,
  units = 69,
) {
  const bound = (step * 0.035) / units;
  let result = profile;
  for (let pass = 0; pass < 12; pass++) {
    let moved = false;
    for (let k = 1; k < profile.length - 1; k++) {
      const i = pass % 2 ? profile.length - 1 - k : k;
      const a = result[i - 1],
        b = result[i],
        c = result[i + 1];
      const d = a + c - 2 * b;
      if (Math.abs(d) <= bound + 1e-8) continue;
      const low = Math.max(a - spacing[i], c - spacing[i + 1]);
      const high = Math.min(a + spacing[i], c + spacing[i + 1]);
      if (low > high) continue;
      const next = Math.max(
        low,
        Math.min(high, (a + c - Math.sign(d) * bound) * 0.5),
      );
      if (Math.abs(next - b) < 1e-9) continue;
      if (result === profile) result = profile.slice();
      moved = true;
      result[i] = next;
    }
    if (!moved) break;
  }
  return result;
}

// Replacing the profile around a bore rebuilds the unsurveyed terrain
// envelope. Retain the same per-face slope limits as the initial deck.
// A contiguous correction is all or nothing. Keep both route ends,
// the observed bore levels and the tangent at each portal unchanged.
export function limitBoreApproaches(
  points: ArrayLike<number>,
  metres: number[],
  step: number,
  fixed: { has(i: number): boolean },
) {
  const input = metres.map((h) => h / 69);
  const limited = cornerGrades(points, input, step);
  if (input === limited) return;
  let i = 0;
  while (i < input.length) {
    if (input[i] === limited[i]) {
      i++;
      continue;
    }
    const start = i;
    let pinned = start === 0 || fixed.has(start - 1);
    do {
      if (fixed.has(i)) pinned = true;
      i++;
    } while (i < input.length && input[i] !== limited[i]);
    if (pinned || i === input.length || fixed.has(i)) continue;
    for (let j = start; j < i; j++) metres[j] = limited[j] * 69;
  }
}
