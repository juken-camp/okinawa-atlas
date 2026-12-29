import { Color, Vector2 } from "three";
import type { Sink } from "./work-shell.ts";

// A round footprint is evidence of a cylindrical tank, not a measured
// roof. A low crown is only inferred when the source has no flat tag.
// Reject self-overlap, missing sectors and very elliptical footprints.
export function capProfile(shape: Vector2[], height: number, flat: boolean) {
  if (flat || shape.length < 7 || height < 3.4) return;
  const centre = shape
    .reduce((a, b) => a.add(b), new Vector2())
    .multiplyScalar(1 / shape.length);
  let min = Infinity,
    max = 0,
    turn = 0,
    sign = 0;
  for (let i = 0; i < shape.length; i++) {
    const a = shape[i],
      b = shape[(i + 1) % shape.length];
    const d = a.distanceTo(centre) * 69;
    min = Math.min(min, d);
    max = Math.max(max, d);
    const cross =
      (a.x - centre.x) * (b.y - centre.y) - (b.x - centre.x) * (a.y - centre.y);
    turn += Math.atan2(
      cross,
      (a.x - centre.x) * (b.x - centre.x) + (a.y - centre.y) * (b.y - centre.y),
    );
    const side = Math.sign(cross);
    if (side && sign && side !== sign) return;
    if (side) sign = side;
  }
  if (
    !sign ||
    Math.abs(Math.abs(turn) - 2 * Math.PI) > 1e-6 ||
    min < 2.4 ||
    min < max * 0.75
  )
    return;
  const rise = Math.min(0.22 * height, 0.15 * min, 3.7);
  return { centre, sign, radius: min, rise, eave: height - rise };
}
export type Cap = NonNullable<ReturnType<typeof capProfile>>;

export function crown(
  shape: Vector2[],
  cap: Cap,
  base: number,
  colour: Color,
  put: Sink,
) {
  const { centre, sign, rise, eave } = cap;
  // All stations are radial fractions of the actual perimeter. The four
  // strips cover it exactly once. The measured peak is never raised.
  const vertex = (p: Vector2, f: number) => {
    const u = (p.x - centre.x) * f,
      v = (p.y - centre.y) * f;
    const y = eave + rise * (1 - 0.85 * f * f - 0.15 * f ** 4);
    put(centre.x + u, base + y / 69, centre.y + v, colour, u * 69, v * 69, -69);
  };
  const stops = [0, 0.38, 0.69, 0.89, 1];
  for (let k = 0; k < shape.length; k++) {
    const a = shape[k],
      b = shape[(k + 1) % shape.length];
    if (a.equals(b)) continue;
    const l = sign < 0 ? a : b,
      r = sign < 0 ? b : a;
    for (let j = 1; j < stops.length; j++) {
      const lo = stops[j - 1],
        hi = stops[j];
      vertex(l, lo);
      vertex(l, hi);
      vertex(r, hi);
      if (lo) {
        vertex(l, lo);
        vertex(r, hi);
        vertex(r, lo);
      }
    }
  }
}
