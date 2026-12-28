import support from "./power-kinds.json" with { type: "json" };

// x and z are the existing 69 m scene units. h and arm dimensions are in metres.
// Never move a support to fit a street, or infer a missing pole from missing tags.
export type Support = {
  x: number;
  z: number;
  h: number;
  kind: string;
  angle: number;
  connected: boolean;
};
type Link = {
  a: Support;
  b: Support;
  drop: number;
  steps: number;
  flip: boolean;
  single: boolean;
};
export type PowerNetwork = { posts: Support[]; lines: Link[] };
const M = 69;
const key = (x: number, z: number) => x + ":" + z;
export function network(
  data: number[][][],
  labels = support.labels,
): PowerNetwork {
  const index = new Map<string, Support>();
  const edges = new Map<Support, number[]>();
  function node(x: number, z: number, h: number) {
    const id = key(x, z);
    let p = index.get(id);
    if (!p) {
      p = {
        x,
        z,
        h,
        kind: labels[index.size] || "-",
        angle: 0,
        connected: false,
      };
      index.set(id, p);
      edges.set(p, []);
    }
    return p;
  }
  const lines: Link[] = [];
  for (const [x, z, u, v, h] of data[1]) {
    const a = node(x, z, h),
      b = node(u, v, h);
    const d = Math.hypot(x - u, z - v);
    if (d < 1e-8) continue;
    const bearing = Math.atan2(u - x, v - z);
    edges.get(a)!.push(bearing);
    edges.get(b)!.push(bearing);
    lines.push({
      a,
      b,
      drop: Math.min(0.043, d * 0.035),
      steps: d > 1.5 ? 12 : 8,
      flip: false,
      single: d * M < 4,
    });
  }
  for (const [x, z] of data[0]) node(x, z, 10);
  const posts = Array.from(index.values());
  for (const p of posts) {
    if (posts.length !== labels.length) p.kind = "-";
    const angles = edges.get(p)!;
    if (!angles.length) continue;
    p.connected = true;
    // Averaging unoriented axes preserves a continuous arm at a bend
    // regardless of the way order or winding in the source.
    let sin = 0,
      cos = 0;
    for (const a of angles) {
      sin += Math.sin(a * 2);
      cos += Math.cos(a * 2);
    }
    p.angle = 0.5 * Math.atan2(sin, cos);
    // At T joints a principal axis could run a cable down a crossbar.
    // Keep the weakest projection usable, with deterministic tie breaking.
    if (angles.length > 1) {
      const score = (a: number) =>
        Math.min(...angles.map((t) => Math.abs(Math.cos(a - t))));
      let best = score(p.angle);
      if (best < 0.38) {
        for (let i = 0; i < 36; i++) {
          const a = (i * Math.PI) / 36,
            s = score(a);
          if (s > best + 1e-5) {
            best = s;
            p.angle = a;
          }
        }
      }
    }
  }
  for (const line of lines) {
    const { a, b } = line;
    const bearing = Math.atan2(b.x - a.x, b.z - a.z);
    line.flip = Math.cos(a.angle - bearing) * Math.cos(b.angle - bearing) < 0;
  }
  return { posts, lines };
}

export function connection(p: Support, phase: number) {
  // Fitted to the contact points of the shared clamp, not the pole centre.
  const lattice = p.kind === "T";
  const u = phase * (lattice ? 2.34 : 0.89);
  const k = p.h === 10 ? 0.204 : 0;
  const height = lattice ? (phase === 0 ? 21.98 : 19.72) : p.h - 0.16;
  const c = Math.cos(p.angle),
    s = Math.sin(p.angle);
  return {
    x: p.x + (c * u + s * k) / M,
    z: p.z + (c * k - s * u) / M,
    h: height / M,
  };
}
export function visitSpan(link: Link, y: number, Y: number, wires: number[]) {
  const { a, b, drop, steps, flip, single } = link;
  const phases = single ? [0] : [-1, 0, 1];
  for (const phase of phases) {
    const p = connection(a, phase);
    const q = connection(b, flip ? -phase : phase);
    let x = p.x,
      z = p.z,
      h = y + p.h;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const X = p.x + (q.x - p.x) * t;
      const Z = p.z + (q.z - p.z) * t;
      const H = (1 - t) * (y + p.h) + t * (Y + q.h) - 4 * drop * t * (1 - t);
      wires.push(x, h, z, X, H, Z);
      x = X;
      z = Z;
      h = H;
    }
  }
}

// Check the existing centre line and half-width as well as the side streets
// before widening any base. The data is read only. Values in metres.
export function pathClear(
  x: number,
  z: number,
  position: { count: number; getX(i: number): number; getZ(i: number): number },
  widths: { count: number; getX(i: number): number },
  here: number,
) {
  const count = Math.floor(widths.count / 2);
  if (count < 2 || position.count < count * 2) return false;
  // The active window ends at ~276 m in x or z and rows are 2 m apart.
  const middle = Math.floor(here * (count - 1));
  const a = Math.max(0, middle - 240),
    b = Math.min(count - 1, middle + 240);
  for (let i = a; i <= b; i++) {
    const j = i * 2;
    const u = ((position.getX(j) + position.getX(j + 1)) * 0.5 - x) * M;
    if (Math.abs(u) > 26) continue;
    const v = ((position.getZ(j) + position.getZ(j + 1)) * 0.5 - z) * M;
    if (u * u + v * v < (widths.getX(j) * 0.5 + 5.4) ** 2) return false;
  }
  return true;
}
