import { BRIDGE } from "./street-profile.ts";
import type { Batch } from "./palm";
import { clearance } from "./rooftop.ts";
import type { Vector2 } from "three";

type Location = {
  x: number;
  z: number;
  y: number;
  dx: number;
  dz: number;
  w: number;
  under: number;
  tags?: number;
};
type Post = { x: number; z: number; y: number; a: number; m: number };
type V = [number, number, number];

// Illustrative above-ground service on built-up, undivided streets. Reject a
// whole span if mapped infrastructure already exists, or it cuts a building.
export function serviceLines(
  batch: Batch,
  station: number,
  length: number,
  sample: (m: number) => Location,
  sites: { ring: Vector2[]; b: number[] }[],
  known: number[][][],
  ox: number,
  oz: number,
  clear: (x: number, z: number) => boolean,
  nearLane: (x: number, z: number, r: number) => boolean,
  obstacles: number[],
) {
  if (sites.length < 5) return 0;
  const here = (x: number, z: number) =>
    Math.abs(x * 69 - ox) < 140 && Math.abs(z * 69 - oz) < 140;
  if (
    known[0].some(([x, z]) => here(x, z)) ||
    known[1].some(([x, z, u, v]) => here(x, z) || here(u, v))
  )
    return 0;
  const at = (p: Post, u: number, h: number, k = 0): V => [
    p.x + Math.cos(p.a) * u + Math.sin(p.a) * k,
    p.y + h,
    p.z - Math.sin(p.a) * u + Math.cos(p.a) * k,
  ];
  const drawn = new Set<Post>();
  function draw(p: Post) {
    if (drawn.has(p)) return;
    drawn.add(p);
    obstacles.push(p.x, p.z);
    function tube(
      u: number,
      k: number,
      h: number,
      top: number,
      r: number,
      R: number,
      col: number,
    ) {
      for (let i = 0; i < 10; i++) {
        const point = (n: number, t: number, d: number) =>
          at(
            p,
            u + Math.cos((n * Math.PI) / 5) * d,
            t,
            k + Math.sin((n * Math.PI) / 5) * d,
          );
        batch.quad(
          point(i, h, r),
          point(i, top, R),
          point(i + 1, top, R),
          point(i + 1, h, r),
          col,
        );
      }
    }
    tube(0, 0, -0.28, 9.9, 0.176, 0.106, 0x998e7b);
    for (const h of [1.6, 5.4, 6.3, 8.2, 9.5])
      tube(0, 0, h, h + 0.074, 0.183 - h * 0.007, 0.183 - h * 0.007, 0x464741);
    batch.box(...at(p, 0, 9.53), 2.05, 0.087, 0.11, 0x596063, p.a);
    batch.box(...at(p, 0, 6.26), 0.86, 0.085, 0.12, 0x595857, p.a);
    for (const u of [-0.89, 0, 0.89]) {
      tube(u, 0, 9.55, 9.86, 0.058, 0.045, 0xd3d0bd);
      for (const h of [9.62, 9.71, 9.8])
        tube(u, 0, h, h + 0.05, 0.089, 0.071, 0x9babad);
    }
    if ((p.m / 32) % 2 === 0) {
      batch.box(...at(p, 0, 7.05), 1.18, 0.09, 0.27, 0x494e4f, p.a);
      tube(0.492, 0, 7.08, 7.91, 0.283, 0.283, 0x829297);
      tube(0.492, 0, 7.91, 8, 0.31, 0.315, 0x606b72);
      for (let j = 0; j < 6; j++)
        batch.box(
          ...at(p, 0.31 + j * 0.07, 7.5, 0.273),
          0.027,
          0.68,
          0.107,
          0x859299,
          p.a,
        );
    }
    // Yellow and black reflective guard on the road face.
    for (let i = 0; i < 9; i++)
      tube(
        0,
        0,
        0.22 + i * 0.12,
        0.34 + i * 0.12,
        0.185,
        0.185,
        i % 2 ? 0x383737 : 0xe6ac34,
      );
  }
  let previous: Post | undefined;
  for (
    let m = Math.max(0, Math.ceil((station - 109) / 32) * 32);
    m <= Math.min(length, station + 131);
    m += 32
  ) {
    const p = sample(m);
    if (p.under || (p.tags ?? 0) & BRIDGE || p.w < 4.5 || p.w > 7) {
      previous = undefined;
      continue;
    }
    const off = p.w / 2 + 1.21;
    const q = {
      x: p.x - p.dz * off,
      z: p.z + p.dx * off,
      a: Math.atan2(p.dx, p.dz),
      y: p.y,
      m,
    };
    if (
      !clear(q.x, q.z) ||
      nearLane((q.x + ox) / 69, (q.z + oz) / 69, 0.4) ||
      !sites.some(
        (s) =>
          s.b[0] < 15 && Math.hypot(s.ring[0].x - q.x, s.ring[0].y - q.z) < 32,
      )
    ) {
      previous = undefined;
      continue;
    }
    const r = previous;
    previous = q;
    if (
      !r ||
      Math.cos(r.a - q.a) < 0.86 ||
      Math.abs(r.y - q.y) > 3.8 ||
      Math.hypot(q.x - r.x, q.z - r.z) > 37
    )
      continue;
    let collision = false;
    for (let n = 0; n <= 16 && !collision; n++) {
      const t = n / 16,
        x = q.x + (r.x - q.x) * t,
        z = q.z + (r.z - q.z) * t;
      if (sites.some((s) => clearance(s.ring, x, z) > 0) || !clear(x, z))
        collision = true;
    }
    if (collision) continue;
    draw(q);
    draw(r);
    for (const [u, h, drop] of [
      [-0.89, 9.84, 0.69],
      [0, 9.84, 0.66],
      [0.89, 9.84, 0.7],
      [-0.35, 6.31, 0.86],
      [0.29, 6.31, 0.93],
    ]) {
      const a = at(q, u, h),
        b = at(r, u, h);
      const point = (i: number, d: number): V => {
        const t = i / 10;
        return [
          a[0] + (b[0] - a[0]) * t + Math.cos(q.a) * d,
          a[1] + (b[1] - a[1]) * t - 4 * t * (1 - t) * drop + d,
          a[2] + (b[2] - a[2]) * t - Math.sin(q.a) * d,
        ];
      };
      const size = h < 8 ? 0.032 : 0.018;
      for (let i = 0; i < 10; i++) {
        const A = point(i, -size),
          B = point(i, size),
          C = point(i + 1, size),
          D = point(i + 1, -size);
        batch.quad(A, B, C, D, 0x262a2b);
        batch.quad(D, C, B, A, 0x262a2b);
      }
    }
  }
  return drawn.size;
}
