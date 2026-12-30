import {reverseCoverage,walkLimit} from "./reach.ts"
// OSM node identity (including grade-separated crossings) is preserved.
// Never draw a fabricated connection between a road and an address / campus.
export type Coord = { lon: number; lat: number; campus?: boolean; facility?: boolean; approximateArrival?: boolean };
export type Route = {
  path: Coord[];
  length: number;
  gaps: [number, number];
  elevation?: (number | null)[]; // at each vertex, raw GSI ground elevation
  refs?: number[]; // Original CSR edge indices, in walking order
  flags?: number[]; // per edge. Crossings and signals refer to the arrival node
};
export type Snap = {
  a: number;
  b: number;
  t: number;
  gap: number;
  point: Coord;
  length: number;
  edge: number;
};
export const steps = 1,
  structure = 2,
  footpath = 4,
  crossing = 8,
  crossingNode = 16,
  signalNode = 32;

const tile = (x: number, y: number) =>
  Math.floor(x / 5000) * 65536 + Math.floor(y / 5000);
export class Network {
  n: number;
  xy: Int32Array;
  offsets: Uint32Array;
  edges: Uint32Array;
  attributes: Uint8Array;
  flags: Uint8Array;
  heights?: Int16Array;
  private dist?:Float64Array
  private prev?:Int32Array
  private via?:Int32Array
  private component: Int32Array;
  private readonly motor: boolean;
  private cells = new Map<number, number[]>();
  private long: number[] = [];
  constructor(buffer: ArrayBuffer, mode: "walk" | "car" = "walk") {
    const bytes = new Uint8Array(buffer);
    const view = new DataView(buffer);
    // Disjoint signatures prevent a drive simulation ever using walking links.
    const car = mode === "car";
    this.motor = car;
    if (bytes.length < 12 || view.getUint32(0) !== (car ? 0x52494445 : 0x57414c4b))
      throw Error("道路データの形式が違います");
    this.n = view.getUint32(4, true);
    const n = this.n,
      count = view.getUint32(8, true);
    if (
      !n ||
      n > 2000000 ||
      count > 6000000 ||
      bytes.length < 12 + 3 * n + count + (car ? 0 : n + count)
    )
      throw Error("道路データが不正です");
    let pos = 12;
    function decode() {
      let v = 0,
        shift = 0;
      while (pos < bytes.length && shift < 32) {
        const b = bytes[pos++];
        v |= (b & 127) << shift;
        if (b < 128) return (v >>> 1) ^ -(v & 1);
        shift += 7;
      }
      throw Error("道路データが途切れました");
    }
    const xy = (this.xy = new Int32Array(n * 2));
    for (let axis = 0; axis < 2; axis++) {
      let v = 0;
      for (let i = axis; i < 2 * n; i += 2) xy[i] = v += decode();
    }
    const offsets = (this.offsets = new Uint32Array(n + 1));
    for (let i = 0; i < n; i++) offsets[i + 1] = offsets[i] + bytes[pos++];
    if (offsets[n] !== count) throw Error("交差点の数が一致しません");
    const edges = (this.edges = new Uint32Array(count));
    const sets = (this.component = new Int32Array(n).fill(-1));
    for (let a = 0; a < n; a++) {
      const x = xy[a * 2],
        y = xy[a * 2 + 1],
        key = tile(x, y);
      let group = this.cells.get(key);
      if (!group) {
        group = [];
        this.cells.set(key, group);
      }
      group.push(a);
      let far = false;
      for (let i = offsets[a]; i < offsets[a + 1]; i++) {
        const b = (edges[i] = a + decode());
        if (b >= n || b < 0) throw Error("道路の接続が不正です");
        if (
          Math.abs(x - xy[b * 2]) > 2600 ||
          Math.abs(y - xy[b * 2 + 1]) > 2600
        )
          far = true;
        let u = this.root(a),
          v = this.root(b);
        if (u === v) continue;
        if (sets[u] > sets[v]) [u, v] = [v, u];
        sets[u] += sets[v];
        sets[v] = u;
      }
      if (far) this.long.push(a);
    }
    if(car){
      if(pos!==bytes.length)throw Error("車道データが正しくありません")
      this.flags=new Uint8Array(n)
      this.attributes=new Uint8Array(count)
      return
    }
    if (pos + n + count !== bytes.length) throw Error("道路属性が不正です");
    this.flags = bytes.subarray(pos, pos + n);
    this.attributes = bytes.subarray(pos + n);
  }
  setElevation(buffer: ArrayBuffer) {
    if (buffer.byteLength !== this.n * 2)
      throw Error("標高点の数が一致しません");
    this.heights = new Int16Array(buffer);
  }
  private root(a: number) {
    while (this.component[a] >= 0) a = this.component[a];
    return a;
  }
  coord(i: number) {
    return { lon: this.xy[2 * i] / 1e6, lat: this.xy[2 * i + 1] / 1e6 };
  }
  private snap(
    p: Coord,
    sx: number,
    sy: number,
    noSteps: boolean,
    required?: number | "street",
    reached?: Float64Array,
  ) {
    const x = p.lon * 1e6,
      y = p.lat * 1e6;
    let best: Snap | undefined,
      limit = required === undefined || (p.facility && !p.campus) ? 200 : 100;
    const k = tile(x, y);
    const lists = [this.long];
    for (let u = -1; u <= 1; u++)
      for (let v = -1; v <= 1; v++) {
        const cell = this.cells.get(k + 65536 * u + v);
        if (cell) lists.push(cell);
      }
    for (const list of lists)
      for (const a of list) {
        const ax = this.xy[2 * a],
          ay = this.xy[2 * a + 1];
        for (let i = this.offsets[a]; i < this.offsets[a + 1]; i++) {
          if (noSteps && this.attributes[i] & steps) continue;
          const b = this.edges[i],
            bx = this.xy[b * 2],
            by = this.xy[b * 2 + 1];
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
          const t = Math.max(0, Math.min(1, (xx * dx + yy * dy) / l2));
          const gap = Math.hypot(xx - t * dx, yy - t * dy);
          if (
            gap < limit &&
            (!reached || Number.isFinite(reached[a]) || (t === 1 && Number.isFinite(reached[b]))) &&
            (required === undefined || (required === "street" ? this.component[this.root(a)] < -64 : this.root(a) === required))
          ) {
            best = {
              a,
              b,
              t,
              edge: i,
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
  private reverse(s: Snap, noSteps: boolean) {
    for (let i = this.offsets[s.b]; i < this.offsets[s.b + 1]; i++)
      if (this.edges[i] === s.a && (!noSteps || !(this.attributes[i] & steps)))
        return true;
    return false;
  }
  private elevation(i: number) {
    const h = this.heights?.[i];
    return h == null || h === -32768 ? null : h / 10;
  }
  private at(s: Snap) {
    const a = this.elevation(s.a),
      b = this.elevation(s.b);
    if (s.t === 0) return a;
    if (s.t === 1) return b;
    return a == null || b == null ? null : a + (b - a) * s.t;
  }
  walkingArea(to:Coord,noSteps=false,limit=walkLimit) {
    if(!Number.isFinite(limit)||limit<=0||limit>walkLimit)return null
    const sx=0.11132*Math.cos(to.lat*Math.PI/180),sy=0.1108
    const initial=this.snap(to,sx,sy,noSteps)
    if(!initial)return null
    // Same 100 m fallback used by routes() at small isolated campus paths.
    const alt=to.campus&&this.component[this.root(initial.a)]>=-64
      ?this.snap(to,sx,sy,noSteps,"street"):undefined
    const end=alt??initial
    // An incoming edge to an in-range point can begin outside the box.
    // Retain the 2,600 microdegree margin used for the long-edge index,
    // and all origins in that index, even across the edge of a grid cell.
    const x=end.point.lon*1e6,y=end.point.lat*1e6
    const dx=limit/sx+2601,dy=limit/sy+2601
    const starts=new Set(this.long)
    for(let i=Math.floor((x-dx)/5000);i<=Math.floor((x+dx)/5000);i++){
      for(let j=Math.floor((y-dy)/5000);j<=Math.floor((y+dy)/5000);j++){
        for(const a of this.cells.get(i*65536+j)??[]){
          if(Math.abs(this.xy[a*2]-x)<=dx&&Math.abs(this.xy[a*2+1]-y)<=dy)starts.add(a)
        }
      }
    }
    const area=reverseCoverage(this,starts,end,!!alt,sx,sy,limit,noSteps?steps:0)
    return area.segments.length?area:null
  }
  // A* for a single destination, one bounded multi-target search when filtering.
  route(from: Coord, to: Coord, noSteps = false): Route | null {
    return this.routes(from, [to], noSteps)[0];
  }
  routes(from: Coord, targets: Coord[], noSteps = false, maxLength = Infinity) {
    const out: (Route | null)[] = targets.map(() => null);
    const sx = 0.11132 * Math.cos((from.lat * Math.PI) / 180),
      sy = 0.1108;
    const initial = this.snap(from, sx, sy, noSteps);
    if (!initial || !targets.length) return out;
    const start = this.root(initial.a);
    const ends = new Map<number, { index: number; e: Snap; tail: number }[]>();
    let single: Coord | undefined;
    for (const [index, to] of targets.entries()) {
      if (
        Math.hypot(
          (to.lon - from.lon) * sx * 1e6,
          (to.lat - from.lat) * sy * 1e6,
        ) >
        maxLength + 401
      )
        continue;
      let e = this.snap(to, sx, sy, noSteps);
      if (!e) continue;
      const end = this.root(e.a);
      let s: Snap = initial;
      if (start !== end) {
        // An attraction may snap to an isolated path inside its grounds.
        // Reconsider only tiny components. Never join disjoint road graphs
        // or add a fictitious last leg. Keep the existing 100 m school limit.
        if ((from.campus || from.facility) && this.component[start] >= -64) {
          const alt = this.snap(from, sx, sy, noSteps, this.component[end] < -64 ? end : "street");
          if (!alt) continue;
          s = alt;
        }
        const street = this.root(s.a);
        if ((to.campus || to.facility) && this.component[end] >= -64 && this.component[street] < -64) {
          e = this.snap(to, sx, sy, noSteps, street);
          if (!e) continue;
        }
        if (street !== this.root(e.a)) continue;
      }
      const exit = e;
      const same = s.a === e.a && s.b === e.b;
      const opposite = s.a === e.b && s.b === e.a;
      if (
        (same || opposite) &&
        ((same ? e.t : 1 - e.t) >= s.t || this.reverse(s, noSteps))
      ) {
        const length = Math.abs((same ? e.t : 1 - e.t) - s.t) * s.length;
        if (length <= maxLength)
          out[index] = {
            path: [s.point, e.point],
            length,
            gaps: [s.gap, e.gap],
            elevation: [this.at(s), this.at(e)],
            flags: [this.attributes[s.edge]],
            refs: [s.edge],
          };
        continue;
      }
      if (s !== initial) {
        const set = new Map<
          number,
          { index: number; e: Snap; tail: number }[]
        >();
        set.set(e.a, [{ index, e, tail: e.t * e.length }]);
        if (this.reverse(e, noSteps) || e.t === 1)
          set.set(e.b, [{ index, e, tail: (1 - e.t) * e.length }]);
        this.find(set, out, s, sx, sy, maxLength, noSteps, e.point, targets);
        continue;
      }
      const add = (id: number, tail: number) => {
        const at = ends.get(id) ?? [];
        at.push({ index, e: exit, tail });
        ends.set(id, at);
      };
      add(e.a, e.t * e.length);
      if (this.reverse(e, noSteps) || e.t === 1) add(e.b, (1 - e.t) * e.length);
      if (targets.length === 1) single = e.point;
    }
    if (ends.size)
      this.find(ends, out, initial, sx, sy, maxLength, noSteps, single, targets);
    return out;
  }
  private find(
    ends: Map<number, { index: number; e: Snap; tail: number }[]>,
    out: (Route | null)[],
    s: Snap,
    sx: number,
    sy: number,
    limit: number,
    noSteps: boolean,
    single: Coord | undefined,
    targets: Coord[],
  ) {
    const dist = (this.dist??=new Float64Array(this.n)).fill(Infinity);
    const prev = this.prev??=new Int32Array(this.n);
    const via = this.via??= new Int32Array(this.n);
    const heap: { id: number; priority: number; cost: number }[] = [];
    const push = (id: number, cost: number, parent: number, edge: number) => {
      if (cost >= dist[id] || cost > limit) return;
      dist[id] = cost;
      prev[id] = parent;
      via[id] = edge;
      const priority =
        cost +
        (single
          ? Math.hypot(
              (this.xy[2 * id] - single.lon * 1e6) * sx,
              (this.xy[2 * id + 1] - single.lat * 1e6) * sy,
            )
          : 0);
      let k = heap.length;
      while (k > 0) {
        const j = (k - 1) >> 1;
        if (heap[j].priority <= priority) break;
        heap[k] = heap[j];
        k = j;
      }
      heap[k] = { id, cost, priority };
    };
    const finish = (id: number, index: number, e: Snap, tail: number) => {
      const length = dist[id] + tail;
      if (length > limit || length >= (out[index]?.length ?? Infinity))
        return;
      const path = [e.point],
        elevation = [this.at(e)],
        refs = [e.edge],
        flags = [this.attributes[e.edge]];
      for (let j = id; j >= 0; j = prev[j]) {
        path.push(this.coord(j));
        elevation.push(this.elevation(j));
        refs.push(via[j]);
        flags.push(this.attributes[via[j]] | this.flags[j]);
      }
      path.push(s.point);
      elevation.push(this.at(s));
      out[index] = {
        length,
        path: path.reverse(),
        gaps: [s.gap, e.gap],
        flags: flags.reverse(),
        refs: refs.reverse(),
        elevation: elevation.reverse(),
      };
    };
    push(s.b, (1 - s.t) * s.length, -1, s.edge);
    if (this.reverse(s, noSteps) || s.t === 0)
      push(s.a, s.t * s.length, -1, s.edge);
    let settled = 0;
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
      settled++;
      const list = ends.get(id);
      if (list) {
        for (const { index, e, tail } of list) {
          finish(id, index, e, tail);
        }
        ends.delete(id);
        // For A* the terminal edge lies on the heuristic, so the first
        // popped endpoint gives the shortest attainable point on that edge.
        if (single || !ends.size) return;
      }
      for (let i = this.offsets[id]; i < this.offsets[id + 1]; i++) {
        const j = this.edges[i];
        if (dist[j] <= cost || (noSteps && this.attributes[i] & steps))
          continue;
        push(
          j,
          cost +
            Math.hypot(
              (this.xy[2 * id] - this.xy[2 * j]) * sx,
              (this.xy[2 * id + 1] - this.xy[2 * j + 1]) * sy,
            ),
          id,
          i,
        );
      }
    }

    // An unbounded, exhausted search proves which nodes could be reached.
    // At large facilities an outbound-only aisle can be closer to the
    // representative point than any entrance. Use the nearest reachable
    // projection (still <200 m) in the same street component. Never shift
    // an address, pin, campus, parking access or a bounded search result.
    if (!this.motor || limit !== Infinity || settled <= 64) return;
    const tried = new Set<number>();
    for (const list of ends.values()) {
      for (const { index } of list) {
        const to = targets[index];
        if (!to.facility || !to.approximateArrival || to.campus || out[index] || tried.has(index)) continue;
        tried.add(index);
        const e = this.snap(to, sx, sy, noSteps, this.root(s.a), dist);
        if (!e) continue;
        finish(e.a, index, e, e.t * e.length);
        if (this.reverse(e, noSteps) || e.t === 1)
          finish(e.b, index, e, (1 - e.t) * e.length);
      }
    }
  }
}
