import * as T from "three";

export type Passage = {
  a: number;
  b: number;
  start: boolean;
  end: boolean;
  covered: boolean;
};
export const front = 4.75;

// The standard scenic walls are centred on even metres. Only put a
// portal at an observed transition to open road, never at the edge of a
// draw window or the start of a trip inside a tunnel.
export function passages(g: T.BufferGeometry, length: number, focus: number) {
  const { under, deck, boreFit } = g.userData;
  const { roadWidth: w, cover } = g.attributes;
  const n = w.count / 2 - 1,
    step = length / n;
  const first = Math.max(0, Math.ceil((focus - 480) / step));
  const last = Math.min(n, Math.floor((focus + 630) / step));
  const spans: Passage[] = [];
  let i = first;
  while (i <= last) {
    if (!under[i]) {
      i++;
      continue;
    }
    const l = i;
    let width = Infinity;
    while (i <= last && under[i]) {
      width = Math.min(width, w.getX(2 * i));
      i++;
    }
    const r = i - 1;
    if ((r - l) * step < 23 || width < 3.2) continue;
    const a = Math.ceil((l - 0.5) * step * 0.5) * 2,
      b = Math.ceil((r + 0.5) * step * 0.5) * 2 - 2;
    const start =
      l > first + 4 &&
      a > front &&
      under.slice(l - 4, l).every((v: number) => !v);
    const end =
      r < last - 4 &&
      b + front < length &&
      under.slice(r + 1, r + 5).every((v: number) => !v);
    // A hillside is supported only by actual relief behind the mouth.
    // In shallow underpasses or below sea level use a low box return.
    const high = (j: number) =>
      boreFit?.[j] &&
      deck(j / n) * 69 > 0.5 &&
      (g.userData.relief[j] - deck(j / n)) * 69 >= 3.6;
    const inside = Math.min(Math.floor((r - l) / 2), Math.ceil(92 / step));
    spans.push({
      a,
      b,
      start,
      end,
      covered: !!((start && high(l + inside)) || (end && high(r - inside))),
    });
  }
  if (!spans.length && !g.userData.sheltered) return spans;
  // A gate covers the taper before the original box. Brightness depends
  // only on station and distance to the mouth, never camera position.
  const data = cover.array;
  data.fill(0, 4 * first, 4 * (last + 1));
  for (const { a, b, start, end } of spans) {
    const x = start ? a - front : a,
      z = end ? b + front : b;
    const lo = Math.max(first, Math.floor((x - 2) / step)),
      hi = Math.min(last, Math.ceil((z + 2) / step));
    for (let k = lo; k <= hi; k++) {
      const m = k * step,
        d = Math.min(start ? m - x : 160, end ? z - m : 160);
      const shade = T.MathUtils.smoothstep(d, -1.2, 3.5);
      const sky =
        (1 / (1 + Math.pow(Math.max(0, d) / 12, 1.65))) *
        (1 - T.MathUtils.smoothstep(d, 75, 130));
      const j = 4 * k;
      data[j] = data[j + 2] = Math.round(shade * 255);
      data[j + 1] = data[j + 3] = data[j] ? Math.round(sky * 255) : 0;
    }
  }
  if (cover instanceof T.BufferAttribute) {
    cover.clearUpdateRanges();
    cover.addUpdateRange(4 * first, 4 * (last - first + 1));
  }
  cover.needsUpdate = true;
  // A reverse seek can return to a page that failed to reload. Once
  // allocated, clear even empty windows so stale shade cannot survive.
  g.userData.sheltered = true;
  return spans;
}
