// Offline check against GSI vector contours. The DEM and these lines
// can be derived from the same surveys. Neither measures a tunnel floor.
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { createHash } from "node:crypto";
import { referenceTile } from "./reference-tile.mjs";
import { approachRoutes, checkPassRoute } from "./approach-routes.mjs";
import { inspectCourse } from "./geometry.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";
const cache = process.argv[2];
if (!cache) throw Error("Supply a private GSI reference cache");
const lines = new Map();
function contours(u, v) {
  const name = "experimental_bvmap/15/" + u + "/" + v + ".pbf";
  if (lines.has(name)) return lines.get(name);
  const bytes = referenceTile(cache, name),
    out = [];
  lines.set(name, out);
  console.error(
    name,
    bytes.length,
    createHash("sha256").update(bytes).digest("hex"),
  );
  const layer =
    bytes.length && new VectorTile(new PbfReader(bytes)).layers.contour;
  if (!layer) return out;
  for (let k = 0; k < layer.length; k++) {
    const feature = layer.feature(k),
      { alti: level } = feature.properties;
    if (!Number.isFinite(level) || level < 0) continue;
    for (const ring of feature.loadGeometry()) {
      for (let i = 1; i < ring.length; i++) {
        const { x: a, y: b } = ring[i - 1],
          { x: c, y: d } = ring[i];
        const x = u * 16 - 448512 + (a * 16) / layer.extent,
          z = v * 16 - 222208 + (b * 16) / layer.extent,
          dx = ((c - a) * 16) / layer.extent,
          dz = ((d - b) * 16) / layer.extent;
        const w = Math.hypot(dx, dz);
        if (w > 0) out.push({ x, z, dx, dz, w, level, name });
      }
    }
  }
  return out;
}
const mm = (x) => +x.toFixed(3);
function intersect(hits, a, b) {
  const { x, z } = a,
    dx = b.x - x,
    dz = b.z - z,
    step = Math.hypot(dx, dz);
  if (!step) return;
  const horizontal = (x) => Math.floor((x + 448512) / 16);
  const vertical = (z) => Math.floor((z + 222208) / 16);
  for (
    let u = horizontal(Math.min(x, b.x));
    u <= horizontal(Math.max(x, b.x));
    u++
  )
    for (
      let v = vertical(Math.min(z, b.z));
      v <= vertical(Math.max(z, b.z));
      v++
    )
      for (const l of contours(u, v)) {
        const X = l.x - x,
          Z = l.z - z;
        if (Math.abs(X) > step + l.w || Math.abs(Z) > step + l.w) continue;
        const det = dx * l.dz - dz * l.dx;
        if (Math.abs(det) < 0.35 * step * l.w) continue;
        const t = (X * l.dz - Z * l.dx) / det,
          r = (X * dz - Z * dx) / det;
        if (t < 0 || t > 1 || r < 0 || r > 1) continue;
        const m = a.m + (b.m - a.m) * t;
        if (hits.some((h) => Math.abs(h.m - m) < 0.5 && h.level === l.level))
          continue;
        const road = a.road + (b.road - a.road) * t - 0.138;
        hits.push({ m: mm(m), road: mm(road), level: l.level, source: l.name });
      }
}
function summary(hits) {
  const values = hits
    .map(({ road, level }) => Math.abs(road - level))
    .sort((a, b) => a - b);
  if (!values.length) throw Error("No contours available for comparison");
  const q = (p) => {
    const r = (values.length - 1) * p,
      i = Math.floor(r);
    return mm(values[i] + (values[Math.ceil(r)] - values[i]) * (r - i));
  };
  return {
    count: values.length,
    mae: mm(values.reduce((s, x) => s + x, 0) / values.length),
    median: q(0.5),
    p95: q(0.95),
  };
}
for (const portalPairs of [false, true]) {
  const dev = [];
  for (const c of [...approachRoutes(), checkPassRoute()]) {
    const hits = [];
    await inspectCourse(
      { ...c, metres: 0 },
      async ({ g, length, at, update }) => {
        const data = g.userData,
          n = g.attributes.position.count / 2 - 1;
        for (let m = 250; m < length + 250; m += 250)
          await update(Math.min(1, m / length));
        let prev;
        for (let m = 0; m <= length; m += 5) {
          const t = m / length,
            k = Math.round(n * t);
          if (data.boreFit?.[k] || data.under[k] || data.tags[k] & BRIDGE) {
            prev = undefined;
            continue;
          }
          const p = at(t);
          const row = { m, x: p.x, z: p.z, road: data.deck(t) * 69 };
          if (prev) intersect(hits, prev, row);
          prev = row;
        }
      },
      { sharedHeight: true, portalPairs },
    );
    if (c.id !== checkPassRoute().id) dev.push(...hits);
    console.log(
      JSON.stringify({ id: c.id, portalPairs, ...summary(hits), hits }),
    );
  }
  console.log(
    JSON.stringify({ id: "development", portalPairs, ...summary(dev) }),
  );
}
