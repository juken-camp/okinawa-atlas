// The front can itself be an estimate. Choose one opposite, recessed
// edge of the real polygon. No windows, buildings or uses are surveyed
// by this test. A notch, an adjacent side or a missing front is left alone.
export function officeReturn(b: number[], front: number) {
  const n = (b.length - 1) / 2, metre = 69 / 128;
  if (n < 4 || front < 0 || front >= n || n % 1) return -1;
  const a = front * 2 + 1, d = 1 + ((front + 1) % n) * 2;
  const fx = b[d] - b[a], fz = b[d+1] - b[a+1];
  const f = Math.hypot(fx, fz);
  if (f * metre < 4.8) return -1;
  let area = 0;
  for (let j = 1, k = b.length - 2; j < b.length; k = j, j += 2)
    area += b[k] * b[j+1] - b[j] * b[k+1];
  if (!area) return -1;
  const side = Math.sign(area) * metre / f;
  let longest = 0, selected = -1;
  for (let i = 0; i < n; i++) {
    const j = 1 + i * 2, k = 1 + ((i + 1) % n) * 2;
    const x = b[j] - b[a], z = b[j+1] - b[a+1];
    const dx = b[k] - b[j], dz = b[k+1] - b[j+1];
    const opposed = -(fx * dx + fz * dz);
    if (opposed <= longest) continue;
    const w = Math.hypot(dx, dz);
    if (w * metre < 7.65 || w * metre > 42 || opposed < .86 * w * f)
      continue;
    // Both ends at least 4.8 m behind the assumed front.
    const start = fx * z - fz * x;
    if (start * side < 4.8 || (start + fx * dz - fz * dx) * side < 4.8)
      continue;
    selected = i;
    longest = opposed;
  }
  return selected;
}

// Role 0 has no entrance. Its six-bit field normally denotes an upstairs
// stair bay (at most 9 columns for an eligible 21 m stair return).
// Reserve the otherwise unreachable 63 for smaller office openings.
// Do not change the room circuit, piers, stair screens or glazing family.
export const returnBay = 63;

// Only a two-pane office bay above street level. Keep the lower floor
// unmodified, including any inset glass, recessed entry or wall bracket.
// Reuse these exact limits for the mirror and the late-evening wash.
const ribbon = { gap: .172, low: .392, high: .844 };
const vertical = { gap: .257, low: .246, high: .831 };
const spread = .056;
export function returnOpening(horizontal: boolean, seed: number) {
  const q = horizontal ? ribbon : vertical;
  return { gap: q.gap + spread * seed, low: q.low + spread * seed, high: q.high };
}
export const returnMask = /* glsl */ `
  bool upperReturn=style==${returnBay * 8}. && indexRC.y>.5;
  if(upperReturn){
    gap=(ribbon?${ribbon.gap}:${vertical.gap})+${spread}*seed;
    low=(ribbon?${ribbon.low}:${vertical.low})+${spread}*seed;
    high=ribbon?${ribbon.high}:${vertical.high};
  }
`;
