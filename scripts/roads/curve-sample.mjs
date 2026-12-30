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

// Pair of projected slopes for a left return. A regular stop
// distance never carries a negative code below -1000.
export function returnShift(mark, t) {
  if (!(mark <= -2048)) return 0;
  const pair = -2048 - mark;
  return (
    ((Math.floor(pair / 256) - 128) * (1 - t) ** 4 +
      ((pair % 256) - 128) * t ** 4) /
    512
  );
}

export function channelShift(mark, t) {
  if (!(mark <= -2048)) return 0;
  const pair = (-2048 - mark) % 65536;
  return (
    (t *
      (1 - t) *
      ((Math.floor(pair / 256) - 128) * (1 - t) + ((pair % 256) - 128) * t)) /
    128
  );
}
