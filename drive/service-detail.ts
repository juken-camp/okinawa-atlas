import { Color, ShapeUtils, Vector2 } from "three";
import type { Sink, workShell } from "./work-shell.ts";

type Model = ReturnType<typeof workShell>;
const silver = new Color(0xbabdb7),
  white = new Color(0xe0e0d7),
  dark = new Color(0x454d51);
const sash = new Color(0x757e81),
  glass = new Color(0x445769);
const enamel = [0x426875, 0x6d8985, 0x74868b, 0x687988, 0xb7b9b3, 0x936459].map(
  (v) => new Color(v),
);
const scale = 69;

// Narrow profiles, drawn as part of the existing nearby shell and omitted
// at distance by buildingView. No new materials, render passes or POI data.
function facing(a: Vector2, b: Vector2, sign: number, base: number, put: Sink) {
  const size = a.distanceTo(b) * scale,
    ux = (b.x - a.x) / size,
    uz = (b.y - a.y) / size;
  type P = readonly [number, number, number];
  const point = (p: P, tint: Color, id: number) => {
    const [u, h, d] = p;
    put(
      a.x + u * ux + sign * d * uz,
      base + h / scale,
      a.y + u * uz - sign * d * ux,
      tint,
      u,
      h,
      id,
    );
  };
  function panel(l: P, r: P, q: P, p: P, tint: Color, id = -71) {
    point(l, tint, id);
    point(r, tint, id);
    point(q, tint, id);
    point(l, tint, id);
    point(q, tint, id);
    point(p, tint, id);
  }
  function box(
    x: number,
    d: number,
    y: number,
    w: number,
    z: number,
    h: number,
    paint: Color,
  ) {
    // Back side is bonded to the wall. The face toward the pavement is
    // complete, with a lit return at both ends, a top and an underside.
    const A = x + w,
      B = d + z,
      C = y + h;
    panel([x, y, B], [A, y, B], [A, C, B], [x, C, B], paint);
    panel([x, y, d], [x, y, B], [x, C, B], [x, C, d], paint);
    panel([A, y, B], [A, y, d], [A, C, d], [A, C, B], paint);
    panel([x, C, B], [A, C, B], [A, C, d], [x, C, d], paint);
    panel([x, y, d], [A, y, d], [A, y, B], [x, y, B], paint);
  }
  function drain(u: number, top: number) {
    // Slender galvanised drainpipe. The inaccessible rear is buried in
    // the panel by 1 cm. Clamps, shade and a separate outlet take the light.
    const r = 0.063;
    let x = u - r,
      d = 0.045;
    for (let j = 1; j <= 5; j++) {
      const t = 0.2 * j * Math.PI,
        b = u - r * Math.cos(t),
        z = 0.045 + 0.093 * Math.sin(t);
      panel([x, -0.14, d], [b, -0.14, z], [b, top, z], [x, top, d], silver);
      x = b;
      d = z;
    }
    for (let y = 0.43; y < Math.min(top - 0.28, 9); y += 2.54)
      box(u - 0.084, 0.038, y, 0.168, 0.115, 0.045, sash);
  }
  return { size, box, panel, drain };
}

export function serviceDetail(
  shape: Vector2[],
  model: Model,
  base: number,
  seed: number,
  put: Sink,
) {
  const { faces, cap } = model;
  if (!faces.length && !cap) return;
  const sign = ShapeUtils.isClockWise(shape) ? -1 : 1;
  const trim = enamel[(seed >>> 5) % enamel.length];
  if (cap) {
    // Rolled rim and an inset guard at the perimeter of larger tanks.
    const { centre, eave, rise, radius } = cap;
    for (let j = 0; j < shape.length; j++) {
      const a = shape[j],
        b = shape[(j + 1) % shape.length];
      if (a.distanceToSquared(b) < 0.01 / (scale * scale)) continue;
      const e = facing(a, b, sign, base, put);
      e.panel(
        [0, eave - 0.14, 0.03],
        [e.size, eave - 0.14, 0.03],
        [e.size, eave, 0.03],
        [0, eave, 0.03],
        white,
      );
      e.panel(
        [0, eave - 0.19, 0],
        [e.size, eave - 0.19, 0],
        [e.size, eave - 0.14, 0.03],
        [0, eave - 0.14, 0.03],
        dark,
      );
      if (rise < 1.14 || radius < 6 || shape.length > 90) continue;
      const p = facing(
        a.clone().lerp(centre, 0.025),
        b.clone().lerp(centre, 0.025),
        sign,
        base,
        put,
      );
      const upper = eave + Math.min(rise - 0.09, 0.98);
      const n = Math.max(1, Math.min(7, Math.round(p.size / 2.41)));
      for (let k = 0; k < n; k++) {
        const x = (p.size * k) / n;
        p.panel(
          [x, eave, 0],
          [x + 0.05, eave, 0],
          [x + 0.05, upper, 0],
          [x, upper, 0],
          silver,
        );
        p.panel(
          [x, eave, 0],
          [x, eave, -0.04],
          [x, upper, -0.04],
          [x, upper, 0],
          silver,
        );
      }
      for (const y of [upper, upper - 0.39]) {
        p.panel(
          [0, y - 0.045, 0.01],
          [p.size, y - 0.045, 0.01],
          [p.size, y, 0.01],
          [0, y, 0.01],
          white,
        );
        p.panel(
          [0, y, 0.01],
          [p.size, y, 0.01],
          [p.size, y, -0.034],
          [0, y, -0.034],
          white,
        );
      }
    }
    return;
  }
  for (const { k, doors, eave, length: w } of faces) {
    if (w < 3.2 || eave < 2.2) continue;
    const { box, panel, drain } = facing(
      shape[k],
      shape[(k + 1) % shape.length],
      sign,
      base,
      put,
    );
    const overhang = Math.min(11, eave) - 0.17;
    const wide = w > 6.5;
    if (wide && k < 14) {
      box(0.025, 0, eave - 0.146, w - 0.05, 0.132, 0.142, trim);
      if (doors || (k + seed) % 3 !== 0) drain(0.21, overhang + 0.096);
      if (w > 17) drain(w - 0.218, overhang + 0.096);
    }
    // Roller guides, a folded steel hood and a wall light at one bay.
    if (doors && doors <= 14 && w / doors > 2.35 && eave > 3.53) {
      for (let i = 0; i < doors; i++) {
        const u = ((i + 0.5) * w) / doors,
          w2 = (0.28 * w) / doors,
          start = u - w2,
          end = u + w2;
        for (const x of [start - 0.085, end - 0.015])
          box(x, 0, -0.16, 0.1, 0.096, 3.364, dark);
        box(start - 0.145, 0.0, 3.147, w2 * 2 + 0.29, 0.25, 0.246, trim);
        box(start - 0.156, 0.122, 3.34, w2 * 2 + 0.312, 0.248, 0.045, silver);
        if (i === seed % doors) {
          box(end + 0.123, 0, 1.23, 0.156, 0.135, 0.256, sash);
          box(start - 0.26, 0.01, 1.22, 0.11, 0.12, 0.57, white);
          panel(
            [end + 0.156, 1.272, 0.14],
            [end + 0.242, 1.272, 0.14],
            [end + 0.242, 1.445, 0.14],
            [end + 0.156, 1.445, 0.14],
            dark,
          );
          if (eave > 4.12) {
            box(u - 0.406, 0, 3.617, 0.812, 0.16, 0.097, dark);
            panel(
              [u - 0.382, 3.58, 0.159],
              [u + 0.382, 3.58, 0.159],
              [u + 0.382, 3.63, 0.18],
              [u - 0.382, 3.63, 0.18],
              white,
              -73,
            );
          }
        }
      }
    }
    if (!wide || eave < 4.93 || (!doors && w < 9)) continue;
    // High strip glazing, interrupted by uprights. Some side elevations
    // remain blind. Tall vents are not a statement about actual tenants.
    if (!doors && (seed + k * 19) % 5 === 2) continue;
    const hi = doors ? 4.635 : Math.min(4.82, eave - 0.42),
      lo = hi - 0.809;
    const l = doors ? 0.101 : 0.67,
      r = w - l;
    panel(
      [l, lo, 0.038],
      [r, lo, 0.038],
      [r, hi, 0.038],
      [l, hi, 0.038],
      glass,
      -72,
    );
    box(l - 0.032, 0, lo - 0.058, r - l + 0.064, 0.174, 0.076, silver);
    box(l - 0.055, 0.0, hi - 0.018, r - l + 0.11, 0.25, 0.082, trim);
    const n = Math.min(36, Math.ceil((r - l) / 1.33));
    for (let i = 0; i <= n; i++) {
      const x = l + (i * (r - l)) / n;
      panel(
        [x - 0.027, lo, 0.079],
        [x + 0.027, lo, 0.079],
        [x + 0.027, hi, 0.079],
        [x - 0.027, hi, 0.079],
        silver,
      );
      panel(
        [x - 0.027, lo, 0.034],
        [x - 0.027, lo, 0.079],
        [x - 0.027, hi, 0.079],
        [x - 0.027, hi, 0.034],
        sash,
      );
    }
  }
}
