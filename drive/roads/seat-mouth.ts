// The first transverse pair outside a steep through road may be half
// pinned. Lifting the free side can swing a long diagonal straight across
// the through lane. Restore that pair's projection only on a complete,
// unrefined ground strip where the opposite mouth can stay unchanged.
export function seatMouths(
  p: number[],
  ids: number[],
  state: number[],
  pairs: number[],
  cells: Map<number, [number, number]>,
  map: Int32Array,
  y: Float64Array,
) {
  const original = (i: number) => p[3 * i + 1];
  let shared: Set<number> | undefined;
  function seat(start: number, end: number) {
    const d = end > start ? 2 : -2;
    const mixed = start + d;
    // branch-grades marks fixed samples with 1, free with 0 and
    // structural ties with 2. Require exactly one free corner here.
    if (
      state[start] !== 1 ||
      state[start + 1] !== 1 ||
      state[mixed] + state[mixed + 1] !== 1
    )
      return;
    const loose = mixed + (state[mixed] === 0 ? 0 : 1);
    if (y[loose] - original(loose) < 0.02 / 69) return;
    const width = Math.hypot(
      p[3 * mixed] - p[3 * mixed + 3],
      p[3 * mixed + 2] - p[3 * mixed + 5],
    );
    const slope = Math.abs(original(mixed) - original(mixed + 1)) / width;
    if (!(width <= 4.1 / 69 && slope > 0.08 && slope < 0.172)) return;
    for (let t = mixed + d; t !== end + d; t += d)
      if (state[t] || state[t + 1]) return;
    const a = Math.min(start, end),
      b = Math.max(start, end);
    const first = cells.get(a)!,
      last = cells.get(b)!;
    if (
      first[1] - first[0] !== 6 ||
      last[1] - last[0] !== 6 ||
      last[1] - first[0] !== 3 * (b - a)
    )
      return;
    // A separated link can still be joined at a rounded mitre. Reject
    // both the alias and the original vertex, in either direction.
    if (!shared) {
      shared = new Set<number>();
      for (let t = 0; t < map.length; t++) if (map[t] !== t) shared.add(map[t]);
    }
    for (let t = a; t <= b + 1; t++) if (map[t] !== t || shared.has(t)) return;

    // The untouched terminal cell belongs to the far junction.
    // Equal-length regular stations between the two ends may only fall.
    const fixed = end - d;
    const candidate = y.slice(a, b + 2);
    for (let t = mixed; t !== fixed; t += d) {
      const f = (t - mixed) / (fixed - mixed);
      for (const side of [0, 1]) {
        if (state[t + side]) continue;
        const z = original(mixed + side) * (1 - f) + y[fixed + side] * f;
        const drop = y[t + side] - z;
        if (drop < 0 || drop > 0.6 / 69) return;
        candidate[t + side - a] = z;
      }
    }
    function score(profile: Float64Array, offset: number) {
      let max = 0,
        steep = 0;
      for (let j = first[0]; j < last[1]; j += 3) {
        const k = ids[j],
          u = ids[j + 1],
          v = ids[j + 2];
        const x = Math.fround(p[k * 3]),
          z = Math.fround(p[k * 3 + 2]);
        const ux = Math.fround(p[u * 3]) - x,
          uz = Math.fround(p[u * 3 + 2]) - z;
        const vx = Math.fround(p[v * 3]) - x,
          vz = Math.fround(p[v * 3 + 2]) - z;
        const h = profile[k - offset],
          dh = profile[u - offset] - h,
          eh = profile[v - offset] - h;
        const det = ux * vz - vx * uz;
        if (!(Math.abs(det) > 1e-8)) return;
        const g =
          Math.hypot(dh * vz - eh * uz, eh * ux - dh * vx) / Math.abs(det);
        max = Math.max(max, g);
        if (g > 0.18) steep++;
      }
      return { max, steep };
    }
    const old = score(y, 0),
      next = score(candidate, a);
    if (old && next && next.max < old.max && next.steep <= old.steep)
      y.set(candidate, a);
  }
  for (let i = 0; i < pairs.length; ) {
    const first = i,
      start = pairs[i];
    let stop = pairs[i + 1];
    i += 2;
    while (i < pairs.length && pairs[i] === stop) {
      stop = pairs[i + 1];
      i += 2;
    }
    if (
      i - first < 8 ||
      i - first > 16 ||
      stop - start !== i - first ||
      !cells.has(start) ||
      !cells.has(stop)
    )
      continue;
    seat(start, stop);
    seat(stop, start);
  }
}
