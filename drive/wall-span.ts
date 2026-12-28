// Measured mesh coordinates in metres, prior to the world transform. A datum
// for a whole building is not a reliable attachment height at the eaves.
type V = readonly [number, number, number];
type Point = readonly [number, number];
type Face = readonly [Point, Point, Point];
type Span = {
  x: number;
  y: number;
  z: number;
  c: number;
  s: number;
  w: number;
  faces: Face[];
};

// Slice triangles parallel to gravity at the mounting point. Keep only the
// continuous wall from the base. An arch or a higher floor behind a terrace
// cannot support a pipe passing through the gap.
function height(faces: Face[], u: number) {
  const intervals: [number, number][] = [];
  for (const face of faces) {
    let bottom = Infinity,
      top = -Infinity;
    for (let i = 0; i < 3; i++) {
      const a = face[i],
        b = face[(i + 1) % 3];
      if ((u - a[0]) * (u - b[0]) > 0 || a[0] === b[0]) continue;
      const v = a[1] + ((u - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
      bottom = Math.min(bottom, v);
      top = Math.max(top, v);
    }
    if (top > bottom) intervals.push([bottom, top]);
  }
  intervals.sort((a, b) => a[0] - b[0]);
  let h = 0;
  for (const [lo, hi] of intervals) {
    if (lo > h + 0.06) break;
    h = Math.max(h, hi);
  }
  return h;
}

// Partition the wall at each projected vertex. On either side of a step
// sample just inside the span so a tall edge does not mask a shorter wall.
function support(faces: Face[], center: number, width: number) {
  const a = center - width / 2,
    b = center + width / 2;
  let cap = Math.min(height(faces, a), height(faces, b), height(faces, center));
  const cuts = new Set<number>();
  for (const face of faces)
    for (const [u] of face) if (u > a && u < b) cuts.add(u);
  for (const u of cuts)
    cap = Math.min(
      cap,
      height(faces, Math.max(a, u - 0.001)),
      height(faces, Math.min(b, u + 0.001)),
    );
  return cap;
}

export function wallIndex() {
  const rows = new Map<number, Span[]>();
  const bin = (z: number) => Math.floor(z / 12);
  return {
    register(x: number, y: number, z: number, w: number, angle: number) {
      const c = Math.cos(angle),
        s = Math.sin(angle);
      const record: Span = { x, y, z, c, s, w, faces: [] };
      const depth = (Math.abs(s) * w) / 2 + 0.12;
      for (let i = bin(z - depth); i <= bin(z + depth); i++) {
        let row = rows.get(i);
        if (!row) rows.set(i, (row = []));
        row.push(record);
      }
      return (u: number, width: number) => support(record.faces, u, width);
    },
    // Called only for vertical faces during the existing triangle pass.
    // The centimetre-quantised mesh and its rounded wall axes can differ by
    // a few cm. Do not include parallel walls behind a setback.
    add(a: V, b: V, c: V) {
      const lo = bin(Math.min(a[2], b[2], c[2])),
        hi = bin(Math.max(a[2], b[2], c[2]));
      for (let i = lo; i <= hi; i++) {
        const row = rows.get(i);
        if (!row) continue;
        for (const w of row) {
          if (i > lo && bin(w.z - (Math.abs(w.s) * w.w) / 2 - 0.12) !== i)
            continue;
          if (
            Math.abs((a[0] - w.x) * w.s + (a[2] - w.z) * w.c) > 0.08 ||
            Math.abs((b[0] - w.x) * w.s + (b[2] - w.z) * w.c) > 0.08 ||
            Math.abs((c[0] - w.x) * w.s + (c[2] - w.z) * w.c) > 0.08
          )
            continue;
          const project = (v: V): Point => [
            (v[0] - w.x) * w.c - (v[2] - w.z) * w.s,
            v[1] - w.y,
          ];
          const face: Face = [project(a), project(b), project(c)];
          if (
            face.every(([u]) => u > w.w / 2) ||
            face.every(([u]) => u < -w.w / 2)
          )
            continue;
          w.faces.push(face);
        }
      }
    },
  };
}

export function fittings(
  at: (u: number, width: number) => number,
  w: number,
  h: number,
  side: number,
) {
  const span = (u: number, width: number) =>
    Math.max(0, Math.min(h, at(u, width) - 0.12));
  const sign = side * (w / 2 - 0.41);
  return {
    pipe: w > 5 ? Math.min(h * 0.98, span(w * 0.47, 0.1)) : 0,
    sign: span(sign, 0.19) >= 5.19,
    unit: span(w * 0.31, 1.02),
    balcony: span(0, w),
  };
}
