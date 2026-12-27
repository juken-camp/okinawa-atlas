import type { Coord, Network, Snap } from "./foot.ts";

// Each segment starts at its cheaper endpoint. Over any portion the distance
// to school is linear, so we can clip at exact time boundaries without
// re-running the search. Keep geographic coordinates in double precision.
export type WalkingArea = {
  anchor: Coord;
  gap: number;
  changed: boolean;
  limit: number;
  segments: Float64Array; // lng0,lat0,cost0,lng1,lat1,cost1 (metres)
};
export const walkBands = [5, 10, 15, 20] as const;
export const bandColors = ["#007966", "#2457ce", "#8b40bb", "#bc5016"] as const;
export const walkLimit = 2000;

type Edge = { from: number; length: number };
type Visit = { id: number; cost: number };
export function reverseCoverage(
  net: Pick<Network, "xy" | "offsets" | "edges" | "attributes" | "n">,
  starts: Iterable<number>,
  goal: Snap,
  changed: boolean,
  sx: number,
  sy: number,
  limit: number,
  excluded: number,
): WalkingArea {
  const { xy, offsets, edges, attributes, n } = net;
  // Insert the goal into the actual edge, including if only one direction
  // is allowed. Equal coordinates at different OSM nodes stay unconnected.
  const finish = goal.t <= 0 ? goal.a : goal.t >= 1 ? goal.b : n;
  const x = (id: number) => (id === n ? goal.point.lon * 1e6 : xy[id * 2]);
  const y = (id: number) => (id === n ? goal.point.lat * 1e6 : xy[id * 2 + 1]);
  const incoming = new Map<number, Edge[]>();
  const add = (a: number, b: number) => {
    const length = Math.hypot((x(a) - x(b)) * sx, (y(a) - y(b)) * sy);
    const list = incoming.get(b);
    if (!list) incoming.set(b, [{ from: a, length }]);
    else if (!list.some((e) => e.from === a)) list.push({ from: a, length });
  };
  for (const a of starts) {
    for (let k = offsets[a]; k < offsets[a + 1]; k++) {
      if (attributes[k] & excluded) continue;
      const b = edges[k];
      if (a === b) continue;
      if (
        finish === n &&
        ((a === goal.a && b === goal.b) || (a === goal.b && b === goal.a))
      ) {
        add(a, finish);
        add(finish, b);
      } else add(a, b);
    }
  }
  // Use an incoming-edge search. The question is where someone can *start*
  // and still get to the school. No reach through a missing node or a gap.
  const distances = new Map<number, number>();
  const heap: Visit[] = [];
  function offer(id: number, cost: number) {
    if (cost > limit || cost >= (distances.get(id) ?? Infinity)) return;
    distances.set(id, cost);
    let i = heap.length;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p].cost <= cost) break;
      heap[i] = heap[p];
      i = p;
    }
    heap[i] = { id, cost };
  }
  offer(finish, 0);
  while (heap.length) {
    const { id, cost } = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      let i = 0;
      while (i * 2 + 1 < heap.length) {
        let k = i * 2 + 1;
        if (k + 1 < heap.length && heap[k + 1].cost < heap[k].cost) k++;
        if (last.cost <= heap[k].cost) break;
        heap[i] = heap[k];
        i = k;
      }
      heap[i] = last;
    }
    if (cost !== distances.get(id)) continue;
    for (const e of incoming.get(id) ?? []) offer(e.from, cost + e.length);
  }
  const packed: number[] = [];
  for (const [a, cost] of distances) {
    for (const { from: b, length } of incoming.get(a) ?? []) {
      const other = distances.get(b);
      // Two walking fronts may meet inside an edge, or leave an unreachable
      // middle. Keep each half once. A one-way road has only one front.
      const both = other != null && incoming.get(b)?.some((e) => e.from === a);
      const span = Math.min(
        limit - cost,
        length,
        both ? (other + length - cost) / 2 : length,
      );
      if (span <= 1e-6) continue;
      const ratio = span / length;
      packed.push(
        x(a) / 1e6,
        y(a) / 1e6,
        cost,
        (x(a) + (x(b) - x(a)) * ratio) / 1e6,
        (y(a) + (y(b) - y(a)) * ratio) / 1e6,
        cost + span,
      );
    }
  }
  return {
    anchor: goal.point,
    gap: goal.gap,
    changed,
    limit,
    segments: new Float64Array(packed),
  };
}

// Reclip an already computed area in memory on pace / time changes.
export function forWalkBands(
  area: WalkingArea,
  pace: number,
  minutes: number,
  emit: (
    band: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    c0: number,
    c1: number,
  ) => void,
) {
  const a = area.segments,
    step = pace * 5,
    limit = Math.min(area.limit, minutes * pace);
  if (!(step > 0) || !Number.isFinite(limit)) return;
  for (let i = 0; i < a.length; i += 6) {
    const start = a[i + 2],
      end = a[i + 5],
      span = end - start,
      stop = Math.min(end, limit);
    if (start >= stop || span <= 0) continue;
    let x = a[i],
      y = a[i + 1];
    for (let b = Math.floor(start / step); b < walkBands.length; b++) {
      const next = Math.min(stop, (b + 1) * step);
      const u = (next - start) / span;
      const nx = a[i] + (a[i + 3] - a[i]) * u;
      const ny = a[i + 1] + (a[i + 4] - a[i + 1]) * u;
      emit(b, x, y, nx, ny, Math.max(start, b * step), next);
      if (next >= stop) break;
      x = nx;
      y = ny;
    }
  }
}

export type ReachDisplay = {
  area?: WalkingArea;
  status: "loading" | "ready" | "missing" | "error";
  endpoint: Coord;
  adjusted: boolean;
  minutes: number;
  pace: number;
  noSteps: boolean;
  spot?: Coord & { name: string; distance?: number };
};
