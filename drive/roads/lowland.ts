import { MathUtils } from "three";
import cuts from "./lowland.json" with { type: "json" };

type Height = (x: number, z: number) => number;
const { lerp } = MathUtils;
const [n, rows] = cuts as [number, number[][]];
const key = (x: number, z: number) => x * 65536 + z;

function sample(values: Map<number, number>, x: number, z: number) {
  const i = Math.floor(x),
    j = Math.floor(z),
    id = key(i, j);
  const a = lerp(values.get(id) ?? 0, values.get(id + 65536) ?? 0, x - i);
  const b = lerp(values.get(id + 1) ?? 0, values.get(id + 65537) ?? 0, x - i);
  return lerp(a, b, z - j);
}

// Runs are packed by horizontal scan line. Index only knots on this
// trip, applying the same fading border as the shared terrain itself.
export function lowerPlain(base: Height, cover: Map<number, number>) {
  const values = new Map<number, number>();
  for (const row of rows) {
    const a = Math.floor(row[0] / 65536),
      z = (row[0] - a * 65536) / n;
    for (let j = 1; j < row.length; j++) {
      const x = (a + j - 1) / n;
      const weight = sample(cover, x, z);
      if (weight) values.set(row[0] + (j - 1) * 65536, row[j] * 0.1 * weight);
    }
  }
  if (!values.size) return;

  // The stored offset is in metres while the host's heights are in
  // atlas units. Even a custom low base must stay clear of sea level.
  function depth(x: number, z: number, h?: number) {
    const cut = sample(values, x * n, z * n);
    if (!cut) return 0;
    return Math.max(0, Math.min(cut, (h ?? base(x, z)) * 69 - 1));
  }
  function height(x: number, z: number) {
    const h = base(x, z);
    return h - depth(x, z, h) / 69;
  }
  return { height, depth };
}
