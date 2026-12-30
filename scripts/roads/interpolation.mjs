// Isolate the two triangle interpolation error at a known section of
// an unwrapped road. Reconstruct at t=.25,.5,.75 from actual Float32
// positions and attributes. This is a CPU diagnostic, paired with captures.
import { curveShift, returnShift } from "./curve-sample.mjs";
import { guideBend } from "../../drive/roads/fillets.ts";
import { pathToFileURL } from "node:url";
import { selected, plan, pathAt } from "./courses.mjs";
import { roadGeometry } from "../../drive/roads/ribbon.ts";
const cross = (x, y, u, v) => x * v - y * u;
function measure(a, b, c, dx, dz, sx, sz, p, q, expected) {
  const det = cross(b.x - a.x, b.z - a.z, c.x - a.x, c.z - a.z);
  const u = cross(p - a.x, q - a.z, c.x - a.x, c.z - a.z) / det;
  const v = cross(b.x - a.x, b.z - a.z, p - a.x, q - a.z) / det;
  if (Math.min(1 - u - v, u, v) < -1e-6) return;
  const mix = (k) => (1 - u - v) * a[k] + u * b[k] + v * c[k];
  const x = mix("px"),
    z = mix("pz"),
    nx = mix("nx"),
    nz = mix("nz");
  const A = -cross(dx, dz, sx, sz),
    B = cross(x, z, sx, sz) - cross(dx, dz, nx, nz),
    C = cross(x, z, nx, nz);
  const h = Math.max(
    -2,
    Math.min(
      2,
      (-2 * C) / Math.max(0.001, B + Math.sqrt(Math.max(0, B * B - 4 * A * C))),
    ),
  );
  const X = nx + h * sx,
    Z = nz + h * sz;
  const local =
    ((x - h * dx) * X + (z - h * dz) * Z) / Math.max(0.001, X * X + Z * Z);
  const t = Math.max(
    0,
    Math.min(1, 1 + (mix("station") + h - c.station) * c.rate),
  );
  return [
    Math.abs(mix("across") - expected),
    Math.abs(local - expected),
    Math.abs(local - mix("track")),
    Math.abs(
      local -
        mix("track") -
        h * c.gradient -
        curveShift(c.code, t, 0) -
        returnShift(c.turn, t),
    ),
  ];
}
export function interpolation(g, track = false, first = 0, last = Infinity) {
  const { position: p, uv, crossAxis: axis, sweepChange: d } = g.attributes;
  const vertex = (i) => {
    const across = (uv.getX(i) - 0.5) * 16.8,
      nx = axis.getX(i),
      nz = axis.getY(i);
    const code = g.userData.walk ? 0 : g.attributes.vergeM.getZ(i);
    const station = uv.getY(i);
    return {
      code,
      turn: g.attributes.markM?.getX(i) ?? -1000,
      station,
      rate: (i >> 1) / Math.max(0.01, station),
      x: p.getX(i) * 69,
      z: p.getZ(i) * 69,
      nx,
      nz,
      across,
      track:
        g.attributes.offsetM.getX(i) +
        (code > 0 ? guideBend((code % 2048) / 1000) : 0),
      gradient: g.attributes.stationChange?.getX(i) ?? 0,
      px: nx * across,
      pz: nz * across,
    };
  };
  const result = [];
  for (let i = 2 * (first + 1); i < p.count && i <= 2 * last; i += 2) {
    const delta = [d.getX(i), d.getY(i), d.getZ(i), d.getW(i)];
    if (Math.hypot(...delta.slice(2)) < 0.01) continue;
    const [a, b, c, f] = [i - 2, i - 1, i, i + 1].map(vertex);
    for (const t of [0.25, 0.5, 0.75]) {
      for (const x of track
        ? [
            a.track +
              (c.track - a.track) * t +
              curveShift(c.code, t, 0) +
              returnShift(c.turn, t),
          ]
        : [-2, -1, 0, 1, 2]) {
        if (Math.min(b.across, f.across) < Math.abs(x)) continue;
        const r = 0.5 + (0.5 * x) / b.across,
          s = 0.5 + (0.5 * x) / f.across;
        const interpolate = (k) =>
          ((1 - r) * a[k] + r * b[k]) * (1 - t) +
          ((1 - s) * c[k] + s * f[k]) * t;
        const X = interpolate("x"),
          Z = interpolate("z");
        const row =
          measure(a, b, c, ...delta, X, Z, x) ??
          measure(c, b, f, ...delta, X, Z, x);
        if (!row) throw Error("Folded cell at " + i);
        result.push(row);
      }
    }
  }
  return result;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const measurements = [];
  for (const c of selected()) {
    if (c.id === "boundary") continue;
    const { route } = plan(c);
    const g = roadGeometry(
      pathAt(route).at,
      route.length,
      c.mode === "walk",
      () => 0,
    );
    measurements.push(...interpolation(g));
    g.dispose();
  }
  for (const k of [0, 1]) {
    const n = measurements.length;
    const sorted = measurements.map((v) => v[k]).sort((a, b) => a - b);
    console.log(
      k ? "bilinear" : "linear",
      n,
      ...[0.5, 0.95, 1].map((p) => sorted[Math.ceil(n * p) - 1]),
      "over 2cm",
      sorted.filter((x) => x > 0.02).length,
    );
  }
}
