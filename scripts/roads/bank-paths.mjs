// Transcribe only paths on a surveyed embankment. Match the same
// walk graph (including the edge ordering) used by the route planner.
// Do not transfer a grade to an unrelated road on the other side.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Network, steps, structure, footpath, crossing } from "../../foot.ts";
import { readRoadIndex } from "../../walk-info.ts";
import { project } from "./courses.mjs";
const input = JSON.parse(readFileSync(0, "utf8"));
const binary = (id) =>
  Uint8Array.from(gunzipSync(readFileSync("public/" + id + ".bin"))).buffer;
const g = new Network(binary("walk-0"));
const notes = await readRoadIndex(binary("walk-info-0"), g);
const point = (i) =>
  project({ lon: g.xy[2 * i] / 1e6, lat: g.xy[2 * i + 1] / 1e6 });
const lines = input.map((line) => line.map(([x, z, m]) => [2 * x, 2 * z, m]));
const units = 69 / 256;
const encode = (p) => [Math.round(p.x * 256), Math.round(p.z * 256)];
const all = lines.flat();
const xmin = Math.min(...all.map((r) => r[0])) - 45,
  xmax = Math.max(...all.map((r) => r[0])) + 45;
const zmin = Math.min(...all.map((r) => r[1])) - 45,
  zmax = Math.max(...all.map((r) => r[1])) + 45;
function nearest([x, z]) {
  let hit;
  for (const [id, line] of lines.entries()) {
    for (let k = 1; k < line.length; k++) {
      const [a, b, m] = line[k - 1],
        [u, v, n] = line[k];
      const dx = u - a,
        dz = v - b;
      const t = Math.max(
        0,
        Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz)),
      );
      const d = Math.hypot(x - a - t * dx, z - b - t * dz) * units;
      if (hit && hit.d <= d) continue;
      hit = {
        id,
        d,
        m: m + t * (n - m),
        side: Math.sign((x - a) * dz - (z - b) * dx),
      };
    }
  }
  return hit;
}
const seen = new Map(),
  roots = lines.map(() => new Set()),
  paths = lines.map(() => []);
const locate = (i) => {
  if (!seen.has(i)) {
    const p = encode(point(i));
    seen.set(i, { p, ...nearest(p) });
  }
  return seen.get(i);
};
for (let i = 0; i < g.n; i++) {
  const [x, z] = encode(point(i));
  if (x < xmin || x > xmax || z < zmin || z > zmax) continue;
  for (let edge = g.offsets[i]; edge < g.offsets[i + 1]; edge++) {
    const j = g.edges[edge];
    const flags = g.attributes[edge];
    if (i >= j || !(flags & footpath) || flags & (steps | structure)) continue;
    const a = locate(i),
      b = locate(j);
    if (a.id !== b.id || Math.max(a.d, b.d) > 8.5) continue;
    // Original paths.py codes. Preserve unknown surface. Reject an
    // explicitly unpaved path and require a mapped crossing as its root.
    const code = notes([edge])[0].flags & 15;
    if (flags & crossing && code === 3) {
      if (a.d < 0.8) roots[a.id].add(j);
      if (b.d < 0.8) roots[b.id].add(i);
      continue;
    }
    if (
      code !== 1 ||
      flags & crossing ||
      Math.min(a.d, b.d) < 2.2 ||
      a.side !== b.side
    )
      continue;
    const len = Math.hypot(b.p[0] - x, b.p[1] - z) * units;
    const scale = Math.abs(b.m - a.m) / len;
    if (!Number.isFinite(scale) || scale < 0.91 || scale > 1.08) continue;
    const c = nearest([(x + b.p[0]) * 0.5, (z + b.p[1]) * 0.5]);
    if (c.id !== a.id || c.d > 8.5 || c.d < 2.2 || c.side !== a.side) continue;
    paths[a.id].push([i, j]);
  }
}
const out = paths.map((rows, k) => {
  const live = roots[k];
  const used = [];
  let changed;
  do {
    changed = false;
    for (const [i, j] of rows) {
      if (live.has(i) === live.has(j)) continue;
      live.add(i);
      live.add(j);
      changed = true;
    }
  } while (changed);
  const knot = (i) => [...locate(i).p, +locate(i).m.toFixed(3)];
  for (const [i, j] of rows)
    if (live.has(i)) {
      const a = knot(i),
        b = knot(j);
      used.push(a[2] < b[2] ? [...a, ...b] : [...b, ...a]);
    }
  return used.sort((a, b) => a[2] - b[2]);
});
console.log(JSON.stringify(out));
