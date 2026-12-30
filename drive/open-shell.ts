import { Color, ShapeUtils, Vector2 } from "three";
import type { Shelter } from "./open-sided.ts";
import type { Sink } from "./work-shell.ts";

// Street coordinates are 69 m per unit. All sizes below are metres.
// The roof boundary is from the footprint. Post spacing, fascias, steel,
// weathering and footings are illustrative. No wall under the slab.
const unit = 69;
const tints = [
  0xc8cecb, 0x849da7, 0xaeb1ae, 0x68858f, 0xbdb4a8, 0xbbced0, 0xd3d4ca,
  0x9cabad,
].map((n) => new Color(n));
const salt = new Color(0x858980),
  underside = new Color(0x969585),
  iron = new Color(0x737d7d);
const turn = (p: Vector2, q: Vector2, r: Vector2) =>
  (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);

function orthogonal(ring: Vector2[]) {
  return (
    ring.length === 4 &&
    ring.every((p, i) => {
      const a = ring[(i + 1) % 4].clone().sub(p),
        b = ring[(i + 3) % 4].clone().sub(p);
      return (
        Math.abs(a.dot(b)) < 0.225 * a.length() * b.length() &&
        Math.min(a.length(), b.length()) * unit >= 2
      );
    })
  );
}
const inside = (p: Vector2, ring: Vector2[]) => {
  let yes = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (
      a.y > p.y !== b.y > p.y &&
      p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
    )
      yes = !yes;
  }
  return yes;
};
type Base = { point: Vector2; ground: number; corners: Vector2[] };

// Work on 2D *footprints*, never texture cutouts. Retain real openings
// in the depth pass and in the walking barrier, including on sloped sites.
export function openShell(
  site: Shelter,
  ring: Vector2[],
  longest: number,
  seed: number,
  sample: (x: number, z: number) => number,
  put: Sink,
  barrier: (a: Vector2, b: Vector2) => void,
  trim: () => void,
  roof?: number,
) {
  const outline = ShapeUtils.triangulateShape(ring.slice(), []);
  if (!outline.length) return false;
  const { height, sturdy, concrete } = site;
  const ground = ring.map((p) => sample(p.x, p.y));
  const anchor = site.attachedTo;
  const base = anchor
    ? sample(anchor[1] / 128, anchor[2] / 128)
    : site.source === "gsi"
      ? Math.max(...ground)
      : ground[0];
  const top = base + height / unit;
  const thickness = Math.min(
    0.55,
    height * 0.106,
    concrete ? 0.28 : sturdy ? 0.22 : 0.12,
  );
  const soffit = top - thickness / unit;
  const origin = ring[longest],
    axis = ring[(longest + 1) % ring.length].clone().sub(origin).normalize();
  const ccw = !ShapeUtils.isClockWise(ring);
  const rect = orthogonal(ring);
  const gauge = Math.min(
    0.58,
    Math.max(
      concrete ? 0.28 : sturdy ? 0.19 : 0.116,
      height * (sturdy ? 0.032 : 0.026),
    ),
  );
  const support = concrete ? -1 : -71;
  const pigment = tints[(seed >>> 7) % tints.length];
  const weathered =
    roof !== undefined && roof >= 0
      ? new Color(roof)
      : tints[(seed >>> 4) % tints.length];
  function horizontal(vertices: Vector2[], y: number, col: Color, id: number) {
    for (const p of vertices) {
      const x = (p.x - origin.x) * unit,
        z = (p.y - origin.y) * unit;
      put(
        p.x,
        y,
        p.y,
        col,
        x * axis.x + z * axis.y,
        z * axis.x - x * axis.y,
        id,
      );
    }
  }
  function side(
    a: Vector2,
    b: Vector2,
    low: number,
    high: number,
    c: Color,
    id: number,
  ) {
    if (high <= low || a.distanceToSquared(b) < 1e-14) return;
    const s = a.distanceTo(b) * unit,
      h = (high - low) * unit;
    put(a.x, low, a.y, c, 0, 0, id);
    put(a.x, high, a.y, c, 0, h, id);
    put(b.x, high, b.y, c, s, h, id);
    put(a.x, low, a.y, c, 0, 0, id);
    put(b.x, high, b.y, c, s, h, id);
    put(b.x, low, b.y, c, s, 0, id);
  }
  function frame(
    path: Vector2[],
    low: number,
    high: number,
    c: Color,
    id: number,
    topCap = false,
  ) {
    for (let j = 0; j < path.length; j++)
      side(path[j], path[(j + 1) % path.length], low, high, c, id);
    if (topCap) {
      const [a, b, d, e] = path;
      horizontal([a, d, b, a, e, d], high, c, id);
    }
  }
  function box(p: Vector2, d: Vector2, w: number, s: number) {
    const v = d.clone().multiplyScalar((0.5 * w) / unit),
      n = new Vector2(-d.y, d.x).multiplyScalar((0.5 * s) / unit);
    return [
      p.clone().sub(v).sub(n),
      p.clone().add(v).sub(n),
      p.clone().add(v).add(n),
      p.clone().sub(v).add(n),
    ];
  }
  const posts: Base[] = [];
  const girders: [Vector2, Vector2][] = [];
  const recess =
    Math.max(gauge * 0.83, Math.min(0.74, 0.14 + 0.08 * height)) / unit;
  for (let i = 0; i < ring.length; i++) {
    if (rect && (i + longest) % 2) continue;
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    const w = a.distanceTo(b) * unit;
    if (w < 0.78) continue;
    const d = b.clone().sub(a).normalize();
    const v = new Vector2(-d.y, d.x).multiplyScalar(ccw ? recess : -recess);
    const count = Math.min(
      18,
      Math.max(1, Math.ceil((w - 0.8) / (sturdy ? 6.8 : 5.4))),
    );
    let first: Vector2 | undefined, last: Vector2 | undefined;
    for (let j = 0; j <= count; j++) {
      const inset = Math.min(0.4, (recess * unit) / w);
      const p = a
        .clone()
        .lerp(b, inset + ((1 - inset * 2) * j) / count)
        .add(v);
      if (
        posts.some(
          (k) => p.distanceTo(k.point) * unit < Math.max(0.84, gauge * 2.75),
        )
      )
        continue;
      const corners = box(p, d, gauge, gauge);
      if (!corners.every((q) => inside(q, ring))) continue;
      const level = sample(p.x, p.y);
      if (level >= soffit - 0.45 / unit) continue;
      posts.push({ point: p, ground: level, corners });
      first ??= p;
      last = p;
    }
    if (first && last && first !== last) girders.push([first, last]);
  }
  // Some PLATEAU footprints split a small projecting part from the
  // main roof. A cantilever can stand without another pair of posts.
  if (posts.length < 2 && !anchor) return false;
  for (const [i, j, k] of outline) {
    const a = ring[i],
      b = ring[j],
      c = ring[k];
    const [u, v] = turn(a, b, c) < 0 ? [b, c] : [c, b];
    horizontal([a, u, v], top, weathered, concrete ? -2 - (seed % 37) : -64);
    horizontal([a, v, u], soffit, underside, support);
  }
  frame(ccw ? ring : ring.slice().reverse(), soffit, top, pigment, support);
  for (const post of posts) {
    frame(post.corners, post.ground - 0.24 / unit, soffit, pigment, support);
    for (let i = 0; i < 4; i++)
      barrier(post.corners[i], post.corners[(i + 1) % 4]);
  }
  trim();
  for (const p of posts) {
    const d = p.corners[1].clone().sub(p.corners[0]).normalize();
    const shoe = box(p.point, d, gauge + 0.135, gauge + 0.135);
    if (shoe.every((q) => inside(q, ring)))
      frame(
        shoe,
        p.ground - 0.18 / unit,
        p.ground + 0.21 / unit,
        salt,
        -1,
        true,
      );
  }
  for (const [a, b] of girders) {
    const direction = b.clone().sub(a).normalize();
    const points = box(
      a.clone().lerp(b, 0.5),
      direction,
      a.distanceTo(b) * unit + gauge * 0.82,
      gauge * 0.86,
    );
    const bottom = soffit - Math.min(0.32, 0.075 * height) / unit;
    frame(points, bottom, soffit - 0.001 / unit, iron, support);
    const [p, q, r, s] = points;
    horizontal([p, q, r, p, r, s], bottom, iron, support);
  }
  return true;
}
