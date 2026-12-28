import type { Area } from "../road-areas.ts";
import { BRIDGE, laneCount } from "../street-profile.ts";
import type { Station } from "./openings.ts";
import { WIDTH, AREA } from "./width.ts";

// A tran:Road face can have holes. A station can touch several adjacent
// faces, a traffic island, and a second carriageway in the same section.
// Cut each polygon using parity, then union only touching intervals.
type Axis = Pick<Station, "x" | "z" | "nx" | "nz">;
type End = { d: number; parallel: boolean };
type Interval = { low: End; high: End };
const cell = (x: number, z: number) =>
  Math.floor(x / 320) * 65536 + Math.floor(z / 320);

const indexed = new WeakMap<Area[], Map<number, Area[]>>();
function grid(areas: Area[]) {
  let cells = indexed.get(areas);
  if (cells) return cells;
  cells = new Map();
  for (const a of areas) {
    for (
      let x = Math.floor((a[0] - 95) / 320);
      x <= Math.floor((a[2] + 95) / 320);
      x++
    ) {
      for (
        let z = Math.floor((a[1] - 95) / 320);
        z <= Math.floor((a[3] + 95) / 320);
        z++
      ) {
        const key = x * 65536 + z;
        let bucket = cells.get(key);
        if (!bucket) cells.set(key, (bucket = []));
        bucket.push(a);
      }
    }
  }
  indexed.set(areas, cells);
  return cells;
}

export function sectionOutline(areas: Area[], s: Axis) {
  if (!areas.length) return;
  const x = s.x * 690,
    z = s.z * 690,
    nx = s.nx,
    nz = s.nz;
  const near = grid(areas).get(cell(x, z));
  if (!near) return;
  const intervals: Interval[] = [];
  for (const [xmin, zmin, xmax, zmax, rings] of near) {
    if (xmin > x + 95 || zmin > z + 95 || xmax < x - 95 || zmax < z - 95)
      continue;
    const hits: End[] = [];
    for (const r of rings) {
      let u = r[r.length - 2] - x,
        v = r[r.length - 1] - z;
      let a = -nz * u + nx * v;
      for (let i = 0; i < r.length; i += 2) {
        const U = r[i] - x,
          V = r[i + 1] - z,
          b = -nz * U + nx * V;
        if (a > 0 !== b > 0) {
          const dx = U - u,
            dz = V - v,
            f = a / (a - b);
          // Keep transverse cuts until after the union: they are often
          // internal seams between two consecutive road polygons.
          hits.push({
            d: ((u + dx * f) * nx + (v + dz * f) * nz) * 0.1,
            parallel: (b - a) ** 2 > 0.72 * (dx * dx + dz * dz),
          });
        }
        u = U;
        v = V;
        a = b;
      }
    }
    hits.sort((l, r) => l.d - r.d);
    for (let k = 1; k < hits.length; k += 2)
      if (hits[k].d - hits[k - 1].d > 1e-6)
        intervals.push({ low: hits[k - 1], high: hits[k] });
  }
  intervals.sort((l, r) => l.low.d - r.low.d);
  for (let i = 0; i < intervals.length; ) {
    const span = intervals[i++];
    while (i < intervals.length && intervals[i].low.d <= span.high.d + 0.021) {
      const q = intervals[i++];
      if (q.high.d > span.high.d) span.high = q.high;
    }
    if (span.low.d < 0 && span.high.d > 0) {
      if (!span.low.parallel || !span.high.parallel) return;
      return { right: -span.low.d, left: span.high.d };
    }
  }
}

type Widths = { right: number; left: number };
function plausible(s: Station, w?: Widths) {
  if (
    !w ||
    !s.link ||
    s.link.kind > 10 ||
    s.bits & BRIDGE ||
    s.link.detail?.layer ||
    s.link.detail?.foot ||
    s.width < 2.6
  )
    return;
  const { left: l, right: r } = w,
    width = l + r;
  if (
    Math.min(l, r) < 1.35 ||
    Math.max(l, r) > 8.38 ||
    Math.abs(l - r) > 3.9 ||
    width < Math.max(2.85, 0.76 * s.width, laneCount(s.bits) * 2.32) ||
    width > s.width + 7
  )
    return;
  return w;
}
function median(ws: Widths[], side: keyof Widths) {
  return ws.map((w) => w[side]).sort((a, b) => a - b)[
    Math.floor(ws.length / 2)
  ];
}

// Infer only the division of the measured outer envelope. A face is
// never a licence to add a lane, a crossing or a connection.
export function fitOutline(
  areas: Area[],
  samples: Station[],
  sources: Uint8Array,
) {
  if (!areas.length) return;
  const trim = new Float64Array(samples.length);
  const widths = samples.map((s) => plausible(s, sectionOutline(areas, s)));
  for (let i = 0; i < samples.length; i++) {
    if (!widths[i]) continue;
    const local: Widths[] = [];
    for (
      let j = Math.max(0, i - 3);
      j <= Math.min(samples.length - 1, i + 3);
      j++
    ) {
      const w = widths[j];
      if (w) local.push(w);
    }
    if (local.length < 4) continue;
    const l = median(local, "left"),
      r = median(local, "right");
    const s = samples[i];
    const agree = local.filter(
      (w) => Math.abs(w.left - l) < 0.8 && Math.abs(w.right - r) < 0.8,
    ).length;
    if (agree < 4) continue;
    const width = l + r;
    const spread =
      local.reduce(
        (sum, w) =>
          sum + Math.min(1, Math.abs(w.left - l) + Math.abs(w.right - r)),
        0,
      ) / local.length;
    const weight = 0.9 - 0.31 * spread;
    const n = laneCount(s.bits);
    if (!(sources[s.index] & WIDTH)) {
      // With no recorded carriageway width, trim the estimate when
      // necessary to leave space inside the *nearer* observed boundary.
      const minimum = Math.max(
        2.65,
        Math.min(s.width, Math.max(n * 2.45, s.width * 0.75)),
      );
      const target = Math.max(
        minimum,
        Math.min(
          2 * Math.min(l, r) - 0.46,
          s.width + (n ? 0.25 : 0.55),
          width - 0.77,
        ),
      );
      trim[i] = weight * (target - s.width);
    }
    const lip = (value: number, extent: number) => {
      const goal = Math.max(
        0.21,
        Math.min(3.35, extent - 0.5 * (s.width + trim[i])),
      );
      return value + weight * (goal - value);
    };
    s.vergeR = lip(s.vergeR, r);
    s.vergeL = lip(s.vergeL, l);
    sources[s.index] |= AREA;
  }
  // At a driveway the outer line disappears briefly. Carry the estimate
  // between compatible sections, but never count this as an observation.
  const compatible = (a: Station, b: Station) =>
    b.link &&
    a.link &&
    a.link.kind === b.link.kind &&
    !(b.bits & BRIDGE) &&
    !b.link.detail?.layer &&
    !b.link.detail?.foot &&
    a.dx * b.dx + a.dz * b.dz > 0.915 &&
    Math.abs(a.width - b.width) < 0.6 &&
    laneCount(a.bits) === laneCount(b.bits);
  let prev = -1;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (prev >= 0 && !compatible(samples[prev], s)) prev = -1;
    if (!(sources[s.index] & AREA)) continue;
    if (prev >= 0 && i - prev <= 7) {
      const a = samples[prev];
      for (let j = prev + 1; j < i; j++) {
        const f = (j - prev) / (i - prev);
        trim[j] = trim[prev] + (trim[i] - trim[prev]) * f;
        const q = samples[j];
        q.vergeR = a.vergeR + (s.vergeR - a.vergeR) * f;
        q.vergeL = a.vergeL + (s.vergeL - a.vergeL) * f;
      }
    }
    prev = i;
  }
  const applied = new Float64Array(trim.length);
  // Filter the correction only. Preserve the original cross-section and
  // the fallback surface wherever the survey does not contribute.
  for (let i = 0; i < samples.length; i++) {
    const a = samples[i];
    if (
      !a.link ||
      a.link.kind > 10 ||
      a.bits & BRIDGE ||
      a.link.detail?.layer ||
      a.link.detail?.foot ||
      sources[a.index] & WIDTH
    )
      continue;
    let correction = 0;
    for (let j = -4; j <= 4; j++) {
      const n = Math.max(0, Math.min(trim.length - 1, i + j));
      if (compatible(a, samples[n]))
        correction += (trim[n] * (5 - Math.abs(j))) / 25;
    }
    applied[i] = correction;
  }
  for (let i = 0; i < samples.length; i++) samples[i].width += applied[i];
}
