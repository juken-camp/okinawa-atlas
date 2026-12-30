// Recover the midpoint of the existing 16 cm edge fade (side ±1)
// or the centre of the driving guide (side 0) in a swept cell.
export function curveShift(code, t, side) {
  if (!(code < 0)) return 0;
  const packed = -code / 2048;
  const channel = side < 0 ? 1 : side > 0 ? 16 : 256;
  const a = (Math.floor(packed / (4096 * channel)) % 16) - 8;
  const b = (Math.floor(packed / channel) % 16) - 8;
  const power = side ? 14 : 4;
  return -(a * (1 - t) ** power + b * t ** power) / (8 * power);
}
