import { wallAt, type BankContext, type BankRun } from "./bank-gaps.ts";
import { distanceSquared, type Link } from "./network.ts";
import type { Station } from "./openings.ts";

type Edge = { run: number; knee: number; ledge: number; lip?: number };
export type Slopes = { right?: Edge; left?: Edge };
const toe = 3.8;

// The downhill side of a switchback can spread considerably further
// than its inside. Leave space before the adjacent normals converge.
function limit(a: Station, b: Station, side: number) {
  const turn = (a.nx * b.nz - a.nz * b.nx) * side;
  if (turn >= 0) return Infinity;
  const x = (b.x - a.x) * 69,
    z = (b.z - a.z) * 69;
  return (0.7 * Math.min(z * a.nx - x * a.nz, z * b.nx - x * b.nz)) / -turn;
}

// Only already accepted dry hillside gaps. The underlying bank is
// fully supported even if there is no room to ease a single slope.
export function gradeSlopes(
  land: BankContext,
  samples: Station[],
  soil: Float32Array,
  gaps: BankRun[],
  height: (x: number, z: number) => number,
  y: (s: Station) => number,
) {
  const out = new Map<number, Slopes>();
  const near = new Set<Link>();
  function clear(s: Station, side: number, r: number, run: number) {
    const n = Math.ceil((run - toe) / 2);
    for (let j = 1; j <= n; j++) {
      const d = (side * (r + toe + ((run - toe) * j) / n)) / 69;
      const p = { x: s.x + s.nx * d, z: s.z + s.nz * d };
      if (
        !(height(p.x, p.z) * 69 > 1.5) ||
        (land.sea?.(p.x, p.z) ?? -Infinity) > -3.5 ||
        wallAt(p, 3, land.walls)
      )
        return false;
      near.clear();
      land.graph.nearby(p, near);
      land.paths?.nearby(p, near);
      for (const e of near)
        if (distanceSquared(p.x, p.z, e) < (e.width * 0.5 + 3) ** 2)
          return false;
    }
    return true;
  }
  function build([a, b, transition]: BankRun, side: number) {
    // A short dip has less space for a gradual taper. Once the toe
    // drops roughly 60 degrees, round the shoulder within a quarter
    // of the additional reach. Keep the old profile on longer slopes.
    const steepness = transition ? 1.8 : 2;
    const fraction = transition ? 0.25 : 0.14;
    const radius = (s: Station) =>
      s.width * 0.5 + (side < 0 ? s.vergeR : s.vergeL);
    const run: number[] = [];
    let steep = false;
    for (let i = a; i <= b; i++) {
      const s = samples[i],
        d = (side * (radius(s) + toe)) / 69;
      if (y(s) - 69 * height(s.x + s.nx * d, s.z + s.nz * d) > steepness * toe)
        steep = true;
      run.push(i > a && i < b ? Math.min(14, 1.54 * soil[i]) : toe);
    }
    if (!steep) return;
    // Taper towards both ends of the whole slope. Do not introduce
    // local switchbacks by pinching the toe around an obstruction.
    for (let j = 1; j < run.length; j++)
      run[j] = Math.min(
        run[j],
        run[j - 1] + 0.55 * (samples[a + j].m - samples[a + j - 1].m),
      );
    for (let j = run.length - 2; j >= 0; j--)
      run[j] = Math.min(
        run[j],
        run[j + 1] + 0.55 * (samples[a + j + 1].m - samples[a + j].m),
      );
    const edges: Edge[] = [];
    for (let j = 1; j < run.length - 1; j++) {
      const width = run[j];
      const s = samples[a + j];
      const reach = Math.min(width, (run[j - 1] + width * 2 + run[j + 1]) / 4);
      const r = radius(s);
      if (
        r + reach >= limit(samples[a + j - 1], s, side) ||
        r + reach >= limit(s, samples[a + j + 1], side) ||
        !clear(s, side, r, reach)
      )
        return;
      // Round the earthen verge in plan, retaining the entire original
      // shoulder. Keep both vertices of the actual pavement unchanged.
      let arc = 0;
      for (let k = -3; k <= 3; k++) {
        const q = samples[Math.max(a, Math.min(b, a + j + k))];
        arc +=
          (side *
            69 *
            ((q.x - s.x) * s.nx + (q.z - s.z) * s.nz) *
            (4 - Math.abs(k))) /
          16;
      }
      const ledge =
        0.022 +
        Math.max(
          0,
          Math.min(0.94, (reach - toe) * fraction) + Math.min(0, arc),
        );
      edges.push({
        run: reach,
        knee: reach * 0.43 + (ledge - 0.022) * 0.57,
        // A short transition can overlap the untrimmed background
        // strip on the same road. Set the soil below both pavements.
        lip: transition ? -0.032 : undefined,
        ledge,
      });
    }
    return edges;
  }
  for (const gap of gaps) {
    const [a, b] = gap;
    const left = build(gap, 1),
      right = build(gap, -1);
    if (left || right)
      for (let j = 1; j < b - a; j++)
        out.set(a + j, { left: left?.[j - 1], right: right?.[j - 1] });
  }
  return out;
}
