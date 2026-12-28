import type { Station } from "./openings.ts";

// Preserve both swept edges *and* their common elevation, not just the
// centreline. Anchor spans globally so a 1 m seek cannot move all knots.
// No camera distance, FOV or time dependency.
export function simplifyRails(
  samples: Station[],
  first: number,
  end: number,
  profile: (s: Station, index: number) => [number, number, number],
  horizontal = 0.023,
  vertical = 0.012,
) {
  const coords: number[] = [];
  for (let i = first; i <= end; i++) {
    const s = samples[i],
      [l, r, y] = profile(s, i);
    coords.push(
      s.x * 69 + l * s.nx,
      s.z * 69 + l * s.nz,
      s.x * 69 + r * s.nx,
      s.z * 69 + r * s.nz,
      y,
    );
  }
  const out: number[] = [first];
  const stride = 5;
  const split = (a: number, b: number) => {
    let error = 1,
      cut = -1;
    for (let i = a + 1; i < b; i++) {
      const f = (i - a) / (b - a);
      const at = (i - first) * stride,
        start = (a - first) * stride,
        stop = (b - first) * stride;
      const d = (k: number) =>
        coords[at + k] -
        coords[start + k] -
        f * (coords[stop + k] - coords[start + k]);
      const v = Math.max(
        (d(0) ** 2 + d(1) ** 2) / horizontal ** 2,
        (d(2) ** 2 + d(3) ** 2) / horizontal ** 2,
        d(4) ** 2 / vertical ** 2,
      );
      if (v > error) {
        error = v;
        cut = i;
      }
    }
    if (cut > 0) {
      split(a, cut);
      split(cut, b);
    } else out.push(b);
  };
  // Reserve the first and last haunches. A vertical bevel at an end
  // must not be stretched into a long wedge by simplification.
  let a = first;
  while (a < end) {
    const b =
      a === first
        ? first + 1
        : a === end - 1
          ? end
          : Math.min(end - 1, a + 12 - (samples[a].index % 12));
    split(a, b);
    a = b;
  }
  return out;
}
