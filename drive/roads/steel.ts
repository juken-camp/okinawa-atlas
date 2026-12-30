import type { Pickets } from "./pickets.ts";
import { Vector3 } from "three";
import type { Details } from "./details.ts";
import type { Alignment } from "./bridges.ts";
import type { Arch } from "./spans.ts";

type Through = Extract<Arch, { rise: number }>;
type Coating = [number, number, number];

// Closed section swept along a member in three dimensions. Use shared
// rings at the bends and shade the webs more softly than the flanges.
export function member(
  b: Details,
  path: Vector3[],
  w: number,
  h: number,
  paint: Coating,
) {
  let last = -1;
  const [foot, web, crown] = paint;
  const bevel = Math.min(0.045, w * 0.11, h * 0.09);
  const outline =
    w < 0.28 || h < 0.28
      ? [
          [-w / 2, -h / 2, foot],
          [-w / 2, h / 2, crown],
          [w / 2, h / 2, crown],
          [w / 2, -h / 2, foot],
        ]
      : [
          [-w / 2 + bevel, -h / 2, foot],
          [-w / 2, -h / 2 + bevel, web],
          [-w / 2, h / 2 - bevel, web],
          [-w / 2 + bevel, h / 2, crown],
          [w / 2 - bevel, h / 2, crown],
          [w / 2, h / 2 - bevel, web],
          [w / 2, -h / 2 + bevel, web],
          [w / 2 - bevel, -h / 2, foot],
        ];
  const n = outline.length;
  for (let i = 0; i < path.length; i++) {
    const d = new Vector3()
      .subVectors(
        path[Math.min(i + 1, path.length - 1)],
        path[Math.max(0, i - 1)],
      )
      .normalize();
    const side = new Vector3(d.z, 0, -d.x).normalize();
    const up = new Vector3().crossVectors(d, side);
    const j = b.position.length / 3;
    const p = new Vector3();
    for (const [x, y, hex] of outline) {
      p.copy(path[i]).addScaledVector(side, x).addScaledVector(up, y);
      b.vertex(p.x, p.y, p.z, hex);
    }
    if (last >= 0) {
      b.strip(last, j, n);
      b.faces.push(last, j, last + n - 1, last + n - 1, j, j + n - 1);
    }
    if (!i || i === path.length - 1) b.cap(j, n);
    last = j;
  }
}

// Steel Langer through arch and Nielsen-Lohse network arch. Only use
// recorded structural types. Member sizes and coatings are illustrative.
export function raisedArch(
  b: Details,
  slats: Pickets,
  at: Alignment,
  a: Through,
  r: number,
  width: number,
  paint?: { web: Coating; flange: Coating },
) {
  const n = a.bays,
    d = a.end - a.start;
  const crossed = a.kind === "nielsen";
  const coat: Coating =
    paint?.web ??
    (crossed ? [0x788994, 0xc4d7d8, 0xe8eadd] : [0x71182e, 0xbe244a, 0xe96c7a]);
  const flange: Coating =
    paint?.flange ??
    (crossed ? [0x6d7b84, 0x98aeae, 0xc9dad7] : [0x70102a, 0xac1f42, 0xd45368]);
  const spread = width / 2 + (crossed ? 0.81 : 0.65);
  const toSpan = (t: number) => at(a.start + t * d);
  const lo = toSpan(0).top - 0.29,
    hi = toSpan(1).top - 0.29;
  const crown = (t: number) => lo + (hi - lo) * t + 4 * a.rise * t * (1 - t);
  const sidePoint = (side: number, t: number, h: number) => {
    const s = toSpan(t),
      x = r + side * spread;
    return new Vector3(
      (s.x - b.ox) * 69 + x * s.nx,
      h,
      (s.z - b.oz) * 69 + x * s.nz,
    );
  };
  const top = (side: number, t: number) => sidePoint(side, t, crown(t));
  const base = (side: number, t: number) =>
    sidePoint(side, t, toSpan(t).top + 0.09);
  const segments = crossed ? 2 * n : n;
  for (const side of [-1, 1]) {
    const x = r + side * spread;
    const rib = [],
      tie = [];
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      rib.push(top(side, t));
      tie.push(sidePoint(side, t, toSpan(t).top - 0.64));
    }
    member(b, rib, crossed ? 1.02 : 0.58, crossed ? 1.58 : 0.83, coat);
    member(b, tie, crossed ? 1.2 : 0.91, 1.7, coat);
    for (let k = 0; k <= n; k++) {
      const t = k / n,
        s = toSpan(t);
      const end = k === 0 || k === n;
      const anchor = (width / 2 + spread) * 0.5;
      b.post(
        s,
        s.top - 1.35,
        r + side * anchor,
        0,
        1.95,
        0.56,
        1.16,
        flange[0],
        flange[1],
      );
      b.post(
        s,
        s.top - 1.49,
        x,
        0,
        crossed ? 1.29 : 1.03,
        end ? 0.86 : 0.54,
        end ? 2.06 : 1.79,
        flange[0],
        coat[2],
      );
      if (end) continue;
      if (crossed) {
        for (const dir of [-1, 1]) {
          const tip = (k + dir * 0.96) / n;
          if (tip < 0.04 || tip > 0.96) continue;
          const v = base(side, t),
            u = top(side, tip);
          slats.wire(v, u);
          member(b, [v, v.clone().lerp(u, 0.072)], 0.165, 0.165, flange);
        }
      } else {
        const h = crown(t) - s.top;
        b.post(s, s.top, x, 0, 0.356, 0.438, h, flange[1], coat[1]);
        b.post(s, s.top + 0.29, x, 0, 0.46, 0.48, 0.58, flange[0], coat[1]);
        b.post(s, crown(t) - 0.59, x, 0, 0.667, 0.81, 0.93, flange[0], coat[1]);
      }
    }
    // Local reinforcement at the arch feet.
    for (const i of [0, 1]) {
      const dir = i ? -1 : 1;
      for (let j = 0; j < 4; j++) {
        const s = toSpan(i + (dir * (1.12 + j * 0.62)) / d);
        b.post(
          s,
          s.top - 1.52,
          x,
          0,
          crossed ? 1.35 : 1.07,
          0.107,
          1.8,
          flange[0],
          flange[2],
        );
      }
    }
  }
  const safe = (t: number) => crown(t) - toSpan(t).top > 6.3;
  for (let i = 1; i < n; i++) {
    const t = i / n,
      u = (i + 1) / n;
    if (!safe(t)) continue;
    member(
      b,
      [top(-1, t), top(1, t)],
      crossed ? 0.59 : 0.4,
      crossed ? 0.92 : 0.6,
      coat,
    );
    if (!crossed && safe(u)) {
      for (const side of [-1, 1])
        member(b, [top(side, t), top(-side, u)], 0.2, 0.212, flange);
    }
  }
}
