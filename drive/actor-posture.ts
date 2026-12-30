import { MathUtils } from "three";

const { smoothstep: smooth } = MathUtils;

// The low-poly exports share two skeletons. Express both hands in the
// same palm frame, with positive depth pointing inwards, and bend the
// fingers before animating the arm. This also keeps split UVs together.
export function relaxHands(
  base: Float32Array,
  kind: Uint8Array,
  arm: Float32Array,
  style: number,
) {
  const compact = style % 2;
  const width = compact ? 0.85 : 1;
  const centre = compact ? 0.211 : 0.242;
  const height = compact ? 0.771 : 0.776;
  const front = compact ? 0.05 : 0.084;
  const sine = 0.56;
  const cosine = Math.sqrt(1 - sine * sine);
  for (let i = 0; i < kind.length; i++) {
    const j = 3 * i;
    if (kind[i] || arm[i] < 0.96 || base[j + 1] > height + 0.08) continue;
    const side = Math.sign(base[j]);
    const x = (Math.abs(base[j]) - centre) / width;
    const z = (base[j + 2] - front) / width;
    let across = cosine * z - sine * x;
    let depth = -cosine * x - sine * z;
    let down = (height - base[j + 1]) / width;
    // Oppose the thumb slightly. Its tip sits above the long fingers.
    const thumb =
      smooth(across, 0.042, 0.066) * (1 - smooth(down, -0.003, 0.016));
    if (thumb) {
      const angle = 0.24 * thumb;
      const c = Math.cos(angle),
        s = Math.sin(angle);
      const u = across - 0.038,
        v = down + 0.061;
      across = 0.038 + c * u - s * v;
      down = -0.061 + c * v + s * u;
    }
    // Flex both sets of knuckles, a little more at the little finger.
    // The second crease is closer to the palm on the outer fingers.
    const finger = smooth(across - 0.23 * down, -0.034, 0.037);
    const flex = (1 - 0.33 * finger) * (1 - thumb);
    const middle = 0.027 + 0.011 * smooth(finger, 0, 0.4);
    for (let k = 0; k < 2; k++) {
      const pivot = k ? -0.003 : middle;
      const offset = k ? -0.006 : 0.005;
      const u = down - pivot,
        v = depth - offset;
      const angle = flex * (k ? 0.21 : 0.32) * smooth(u, -0.016, 0.016);
      const c = Math.cos(angle),
        s = Math.sin(angle);
      depth = offset + c * v + s * u;
      down = pivot + c * u - s * v;
    }
    across += (0.23 * down - across) * 0.13 * smooth(down, 0, 0.065);
    base[j] = side * (centre - width * (sine * across + cosine * depth));
    base[j + 1] = height - width * down;
    base[j + 2] = front + width * (cosine * across - sine * depth);
  }
}
