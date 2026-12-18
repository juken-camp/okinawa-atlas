// Coordinates in the archive use integer microdegrees. Shared OSM node IDs
// define junctions, so overlapping roads at different levels stay separate.
export type Coord = { lon: number; lat: number; campus?: boolean };
export type Route = { path: Coord[]; length: number; gaps: [number, number] };
type Snap = {
  a: number;
  b: number;
  t: number;
  gap: number;
  point: Coord;
  length: number;
};
export class Network {
  n: number;
  xy: Int32Array;
  offsets: Uint32Array;
  edges: Uint32Array;
  private component: Int32Array;
  constructor(buffer: ArrayBuffer) {
    const [n, count] = new Uint32Array(buffer, 0, 2);
    if (!n || buffer.byteLength !== 4 * (3 + 3 * n + count))
      throw Error("道路データが不正です");
    this.n = n;
    this.xy = new Int32Array(buffer, 8, 2 * n);
    this.offsets = new Uint32Array(buffer, 8 + 8 * n, n + 1);
    this.edges = new Uint32Array(buffer, 12 + 12 * n, count);
    // Weak connectivity only rules out impossible routes. A* still observes direction.
    const sets = (this.component = new Int32Array(n).fill(-1));
    for (let a = 0; a < n; a++) {
      for (let i = this.offsets[a]; i < this.offsets[a + 1]; i++) {
        let u = this.root(a),
          v = this.root(this.edges[i]);
        if (u === v) continue;
        if (sets[u] > sets[v]) [u, v] = [v, u];
        sets[u] += sets[v];
        sets[v] = u;
      }
    }
  }
  private root(a: number) {
    while (this.component[a] >= 0) a = this.component[a];
    return a;
  }
  coord(i: number) {
    return { lon: this.xy[2 * i] / 1e6, lat: this.xy[2 * i + 1] / 1e6 };
  }
  private snap(p: Coord, sx: number, sy: number, required?: number) {
    const x = p.lon * 1e6,
      y = p.lat * 1e6;
    let best: Snap | undefined,
      limit = required === undefined ? 200 : 100;
    for (let a = 0; a < this.n; a++) {
      const ax = this.xy[2 * a],
        ay = this.xy[2 * a + 1];
      for (let i = this.offsets[a]; i < this.offsets[a + 1]; i++) {
        const b = this.edges[i],
          bx = this.xy[2 * b],
          by = this.xy[2 * b + 1];
        if (
          Math.min(ax, bx) > x + 2100 ||
          Math.max(ax, bx) < x - 2100 ||
          Math.min(ay, by) > y + 1900 ||
          Math.max(ay, by) < y - 1900
        )
          continue;
        const dx = (bx - ax) * sx,
          dy = (by - ay) * sy,
          xx = (x - ax) * sx,
          yy = (y - ay) * sy;
        const l2 = dx * dx + dy * dy;
        if (l2 === 0) continue;
        const t = Math.max(0, Math.min(1, (dx * xx + dy * yy) / l2)),
          gap = Math.hypot(xx - t * dx, yy - t * dy);
        if (
          gap < limit &&
          (required === undefined || this.root(a) === required)
        ) {
          best = {
            a,
            b,
            t,
            gap,
            point: {
              lon: (ax + (bx - ax) * t) / 1e6,
              lat: (ay + (by - ay) * t) / 1e6,
            },
            length: Math.sqrt(l2),
          };
          limit = gap;
        }
      }
    }
    return best;
  }
  private reverse(s: Snap) {
    for (let i = this.offsets[s.b]; i < this.offsets[s.b + 1]; i++)
      if (this.edges[i] === s.a) return true;
    return false;
  }
  // A* with an admissible straight-line heuristic. No invented links from
  // building centroids to the street. Report both missing approaches separately.
  route(from: Coord, to: Coord): Route | null {
    const sx = 0.11132 * Math.cos(((from.lat + to.lat) * Math.PI) / 360),
      sy = 0.1108;
    let s = this.snap(from, sx, sy),
      e = this.snap(to, sx, sy);
    if (!s || !e) return null;
    const start = this.root(s.a),
      end = this.root(e.a);
    if (start !== end) {
      // A campus centroid can fall on an isolated internal path. Only offer
      // a nearby street on the connected network, never a link across the gap.
      if (
        from.campus &&
        this.component[start] >= -64 &&
        this.component[end] < -64
      )
        s = this.snap(from, sx, sy, end);
      else if (
        to.campus &&
        this.component[end] >= -64 &&
        this.component[start] < -64
      )
        e = this.snap(to, sx, sy, start);
      else return null;
      if (!s || !e) return null;
    }
    const gaps: [number, number] = [s.gap, e.gap];
    if (s.a === e.a && s.b === e.b && (s.t <= e.t || this.reverse(s)))
      return {
        length: Math.abs(e.t - s.t) * s.length,
        gaps,
        path: [s.point, e.point],
      };
    const dist = new Float64Array(this.n).fill(Infinity),
      prev = new Int32Array(this.n).fill(-1);
    const heap: { id: number; priority: number; cost: number }[] = [];
    const push = (id: number, cost: number, parent: number) => {
      if (cost >= dist[id]) return;
      dist[id] = cost;
      prev[id] = parent;
      const priority =
        cost +
        Math.hypot(
          (this.xy[2 * id] - e.point.lon * 1e6) * sx,
          (this.xy[2 * id + 1] - e.point.lat * 1e6) * sy,
        );
      let k = heap.length;
      while (k > 0) {
        const j = (k - 1) >> 1;
        if (heap[j].priority <= priority) break;
        heap[k] = heap[j];
        k = j;
      }
      heap[k] = { id, cost, priority };
    };
    push(s.b, (1 - s.t) * s.length, -1);
    if (this.reverse(s) || s.t === 0) push(s.a, s.t * s.length, -1);
    const reverseEnd = this.reverse(e);
    while (heap.length) {
      const { id, cost } = heap[0],
        last = heap.pop()!;
      if (heap.length) {
        let k = 0;
        while (2 * k + 1 < heap.length) {
          let j = 2 * k + 1;
          if (j + 1 < heap.length && heap[j + 1].priority < heap[j].priority)
            j++;
          if (heap[j].priority >= last.priority) break;
          heap[k] = heap[j];
          k = j;
        }
        heap[k] = last;
      }
      if (dist[id] !== cost) continue;
      if (id === e.a || (id === e.b && (reverseEnd || e.t === 1))) {
        const path = [e.point];
        for (let j = id; j >= 0; j = prev[j]) path.push(this.coord(j));
        path.push(s.point);
        return {
          length: cost + (id === e.a ? e.t : 1 - e.t) * e.length,
          path: path.reverse(),
          gaps,
        };
      }
      for (let i = this.offsets[id]; i < this.offsets[id + 1]; i++) {
        const j = this.edges[i];
        if (dist[j] <= cost) continue;
        push(
          j,
          cost +
            Math.hypot(
              (this.xy[2 * id] - this.xy[2 * j]) * sx,
              (this.xy[2 * id + 1] - this.xy[2 * j + 1]) * sy,
            ),
          id,
        );
      }
    }
    return null;
  }
}
