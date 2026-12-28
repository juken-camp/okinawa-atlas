import type { Batch } from "./palm.ts";
import equipment from "./service-gear.json" with { type: "json" };

// All fittings, dimensions, metalwork, fading and paint are illustrative.
// Local x runs along the crossarm, y up, z along the feeder, in metres.
export type Pin = [number, number, number];
type Surface = Pick<Batch, "tri" | "quad" | "box">;
type Part = keyof typeof equipment;
type Triangle = [Pin, Pin, Pin, number];
const metal = [
  0x232625, 0x343732, 0x414642, 0x525854, 0x5b6260, 0x606a68, 0x697673,
  0x738181, 0x798581, 0x858f8c, 0x939b98, 0x9da3a2, 0xadb2ad, 0xb9c0ba,
  0xc3c4bb, 0xd4d8cc,
];
const assembled = new Map<Part, Triangle[]>();

// From the CC0 Poly Haven fittings. The source uses a 6 m timber pole;
// only its fittings are retained and fitted to a tapered concrete shaft.
function hardware(name: Part) {
  const hit = assembled.get(name);
  if (hit) return hit;
  const [v, idx, tone] = equipment[name] as [number[], number[], string];
  const vertices: Pin[] = [];
  for (let i = 0; i < v.length; i += 3) {
    const x = 0.001 * v[i],
      h = 0.001 * v[i + 1],
      z = 0.001 * v[i + 2];
    vertices.push(
      name === "can"
        ? [x * 1.78, 7.72 + (h - 4) * 1.53, z * 1.77]
        : name === "box"
          ? [x * 1.87, 8.56 + (h - 5.08) * 1.4, z * 1.76]
          : [x * (0.89 / 0.45), 9.84 + (h - 5.8) * 1.59, z * 1.65],
    );
  }
  const result: Triangle[] = [];
  for (let i = 0; i < idx.length; i += 3) {
    result.push([
      vertices[idx[i]],
      vertices[idx[i + 1]],
      vertices[idx[i + 2]],
      metal[parseInt(tone[i / 3], 16)],
    ]);
  }
  assembled.set(name, result);
  return result;
}
function skin(out: Surface, centre: Pin, yaw: number) {
  const [x, y, z] = centre,
    C = Math.cos(yaw),
    S = Math.sin(yaw);
  function position(u: number, h: number, k: number): Pin {
    return [x + C * u + S * k, y + h, z - S * u + C * k];
  }
  function cylinder(
    low: number,
    high: number,
    r: number,
    R: number,
    fill: number,
    n: number,
    wrap = false,
  ) {
    const point = (i: number, v: number, d: number) =>
      position(
        Math.cos((2 * Math.PI * i) / n) * d,
        v,
        Math.sin((2 * Math.PI * i) / n) * d,
      );
    for (let i = 0; i < n; i++) {
      const shade = wrap
        ? i % 4 < 2
          ? i % 4
            ? 0xc59727
            : 0xd5ac39
          : 0x3d4140
        : fill;
      out.quad(
        point(i, low, r),
        point(i, high, R),
        point(i + 1, high, R),
        point(i + 1, low, r),
        shade,
      );
    }
  }
  const fit = (name: Part) => {
    for (const [a, b, c, tint] of hardware(name))
      out.tri(position(...a), position(...b), position(...c), tint);
  };
  function block(
    u: number,
    v: number,
    k: number,
    w: number,
    h: number,
    d: number,
    tint: number,
  ) {
    out.box(...position(u, v, k), w, h, d, tint, yaw);
  }
  return { cylinder, block, fit, position };
}

export function distribution(
  batch: Surface,
  centre: Pin,
  yaw: number,
  transformer: boolean,
  detail: boolean,
  guard: boolean,
) {
  const { cylinder, block, fit } = skin(batch, centre, yaw);
  const n = detail ? 16 : 8;
  const surface = transformer ? 0xa09d91 : 0x96948c;
  cylinder(-0.29, 0.14, 0.177, 0.175, 0x76746b, n);
  cylinder(0.14, 9.91, 0.175, 0.103, surface, n);
  if (detail) {
    // Concrete foot, metal bands and a faded black/yellow wrap, not a
    // continuous stack of rings. None protrudes beyond the 19 cm base.
    if (guard) cylinder(0.21, 1.21, 0.181, 0.178, 0, 20, true);
    for (const h of guard
      ? [0.205, 1.199, 2.12, 5.47, 6.35, 7.32, 9.47]
      : [1.81, 5.47, 6.35, 7.32, 9.47]) {
      const r = Math.max(0.115, 0.188 - 0.0072 * h);
      cylinder(h, h + 0.043, r, r, 0x505453, 12);
    }
    for (let i = 0; i < 8; i++)
      block(
        i % 2 ? 0.22 : -0.22,
        3.26 + i * 0.42,
        0,
        0.2,
        0.032,
        0.038,
        0x606360,
      );
    // Paired equipment brackets and contact hardware.
    fit("arm");
    if (transformer) {
      fit("can");
      fit("box");
      fit("fuse");
      block(-0.36, 7.09, 0, 0.8, 0.078, 0.28, 0x646b68);
    }
  } else {
    block(0, 9.42, 0.18, 2.17, 0.13, 0.145, 0x696c68);
    for (const u of [-0.89, 0, 0.89])
      block(u, 9.68, 0.204, 0.126, 0.39, 0.135, 0x99a5a0);
    if (transformer) block(-0.405, 7.64, 0, 0.59, 0.91, 0.52, 0x848b8a);
  }
  block(0, 6.27, 0, 0.87, 0.083, 0.14, 0x5f6362);
}

// A narrow alternative on unmapped connections or close to other features.
// Keep the same wire attachment points and the same pole centre.
export function monopole(out: Surface, tower: boolean) {
  const { cylinder, block } = skin(out, [0, 0, 0], 0);
  cylinder(-0.4, 22, 0.19, 0.107, 0x929996, 10);
  for (const h of [1.73, 8, 15.5, 19.14])
    cylinder(h, h + 0.13, 0.197 - h * 0.003, 0.197 - h * 0.003, 0x596061, 8);
  const wide = tower ? 2.34 : 0.89;
  block(0, tower ? 19.3 : 21.45, 0, wide * 2 + 0.32, 0.17, 0.17, 0x616869);
  for (const side of [-1, 1])
    block(wide * side, tower ? 19.52 : 21.66, 0, 0.128, 0.44, 0.128, 0x798c93);
}

export function lattice(out: Surface, detail: boolean) {
  const { block } = skin(out, [0, 0, 0], 0);
  // Triangular sections keep the steel angles readable against the sky
  // without adding dozens of separate shadow draws per pylon.
  function spar(a: Pin, b: Pin, width: number, colour: number) {
    let dx = b[0] - a[0],
      dy = b[1] - a[1],
      dz = b[2] - a[2];
    const l = Math.hypot(dx, dy, dz);
    if (l < 0.0001) return;
    dx /= l;
    dy /= l;
    dz /= l;
    const r = Math.hypot(dx, dz);
    const x = r ? dz / r : 1,
      z = r ? -dx / r : 0;
    const pts = (p: Pin, i: number): Pin => {
      const u = width * Math.cos((i * Math.PI * 2) / 3),
        v = width * Math.sin((i * Math.PI * 2) / 3);
      return [
        p[0] + x * u + dy * z * v,
        p[1] + (dz * x - dx * z) * v,
        p[2] + z * u - dy * x * v,
      ];
    };
    for (let i = 0; i < 3; i++)
      out.quad(pts(a, i), pts(a, i + 1), pts(b, i + 1), pts(b, i), colour);
  }
  const levels = detail
    ? [0, 2.5, 4.9, 7.2, 9.3, 11.35, 13.25, 15, 16.6, 18.2, 19.45, 20.84, 21.96]
    : [0, 4.9, 9.3, 13.25, 16.6, 19.45, 21.96];
  const radius = (y: number) => 1.48 - 0.067 * y;
  const corner = (i: number, y: number): Pin => [
    i === 0 || i === 3 ? -radius(y) : radius(y),
    y,
    i < 2 ? -radius(y) : radius(y),
  ];
  for (let side = 0; side < 4; side++) {
    const at = corner(side, 0);
    block(at[0], -0.03, at[2], 0.56, 0.92, 0.56, 0x928d82);
    spar(at, corner(side, 21.96), 0.099, 0x7b8080);
    for (let n = 1; n < levels.length; n++) {
      const y = levels[n - 1],
        Y = levels[n],
        other = (side + 1) % 4;
      const a = corner(side, y),
        b = corner(other, y),
        c = corner(side, Y),
        d = corner(other, Y);
      spar(a, d, 0.052, 0x6e7578);
      if (detail || n % 2) spar(c, b, 0.048, 0x89908f);
      if (n % 2 || !detail) spar(c, d, 0.057, 0x777c78);
    }
  }
  for (const side of [-1, 1]) {
    const tip: Pin = [2.63 * side, 19.42, 0];
    for (const d of [-1, 1]) {
      spar([0, 19.45, d * 0.23], tip, 0.105, 0x636c6c);
      spar([0, 20.84, d * 0.12], tip, 0.055, 0x839191);
    }
    block(side * 2.34, 19.57, 0, 0.167, 0.34, 0.167, 0x879495);
  }
  block(0, 21.84, 0, 0.12, 0.36, 0.12, 0x9aa2a1);
}
