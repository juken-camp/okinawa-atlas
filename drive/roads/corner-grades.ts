// Grade is rise divided by the *altitude of a triangle in plan*, which
// can be much shorter than the centre-line interval on the inside of a bend.
// For each pair of faces keep the more restrictive height difference.
// Both sides of a cross-section must remain at the same elevation.
export function cornerGrades(
  points: ArrayLike<number>,
  profile: number[],
  step: number,
) {
  const n = profile.length;
  const spacing = new Float64Array(n);
  const slope = (step * 0.145) / 69;
  let bounded = false;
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
  for (let i = 1; i < n; i++) {
    const a = 6 * (i - 1);
    const d = Math.min(
      distance(a, a + 3, a + 6),
      distance(a + 6, a + 9, a + 3),
    );
    const cap = (spacing[i] = Math.min(slope, d * 0.172));
    if (Math.abs(profile[i] - profile[i - 1]) > cap + 1e-7) bounded = true;
  }
  if (!bounded) return profile;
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
  return upper.map((h, i) => (h + lower[i]) * 0.5);
}
