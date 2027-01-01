// Rebuild locally from already bundled OpenStreetMap derivatives (ODbL).
// Bearings and heights are illustrative. No traffic or lighting rules.
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { deepStrictEqual } from "node:assert";
import { Network, footpath, structure, steps, crossing } from "../foot.ts";
import { BRIDGE, crossWidth } from "../drive/street-profile.ts";
import {
  lampPage,
  encodeAim,
  nearestLightFace,
} from "../drive/lamp-bearing.ts";
const rows = (file) =>
  JSON.parse(gunzipSync(readFileSync("public/" + file + ".bin")));
const available = new Set(JSON.parse(readFileSync("map-index.json")));
const all = JSON.parse(readFileSync("drive/wayside.json"));
const table = {},
  counts = [0, 0, 0, 0];
const path = "drive/lamp-facing.json";
const span = 128 * 69;
const scale = 69 / 128;
const cell = (n) => Math.floor(n / 18);
let total = 0;
// Separate footpaths are in the navigation graph only. Use one directed
// copy of each unambiguous ground-level edge. The path width below is an
// estimate for this fit only. Never use elevated links or crossings.
const footWays = new Map();
const mercator = (lon, lat) => [
  (((lon + 180) / 360) * 4096 - 3504) * span,
  ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * 2048 - 1736) *
    span,
];
for (let i = 0; i < 4; i++) {
  const data = gunzipSync(readFileSync("public/walk-" + i + ".bin"));
  const roads = new Network(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
  );
  for (let a = 0; a < roads.n; a++) {
    for (let k = roads.offsets[a]; k < roads.offsets[a + 1]; k++) {
      const b = roads.edges[k],
        bits = roads.attributes[k];
      if (b <= a || !(bits & footpath) || bits & (structure | steps | crossing))
        continue;
      const p = roads.coord(a),
        q = roads.coord(b);
      const [x, z] = mercator(p.lon, p.lat),
        [X, Z] = mercator(q.lon, q.lat);
      if (Math.hypot(x - X, z - Z) > 200) continue;
      const seg = [1.9, x, z, X, Z];
      for (
        let u = Math.floor(Math.min(x, X) / span);
        u <= Math.max(x, X) / span;
        u++
      ) {
        for (
          let v = Math.floor(Math.min(z, Z) / span);
          v <= Math.max(z, Z) / span;
          v++
        ) {
          const id = 3504 + u + "-" + (1736 + v);
          if (!footWays.has(id)) footWays.set(id, []);
          footWays.get(id).push(seg);
        }
      }
    }
  }
}
for (const key of [...all].sort()) {
  const lamps = rows("wayside/" + key).filter((r) => r[0] === "light");
  if (!lamps.length) continue;
  const grid = new Map(),
    tiles = new Set();
  for (const [, x, z] of lamps) {
    for (let i = cell(x - 16); i <= cell(x + 16); ++i)
      for (let j = cell(z - 16); j <= cell(z + 16); ++j)
        grid.set(i * 65536 + j, []);
    for (let u = Math.floor((x - 16) / span); u <= (x + 16) / span; u++)
      for (let v = Math.floor((z - 16) / span); v <= (z + 16) / span; v++)
        tiles.add(3504 + u + "-" + (1736 + v));
  }
  for (const id of tiles) {
    if (!available.has(id)) continue;
    for (const seg of footWays.get(id) || []) {
      const [, x, z, X, Z] = seg;
      for (let i = cell(Math.min(x, X)); i <= cell(Math.max(x, X)); i++)
        for (let j = cell(Math.min(z, Z)); j <= cell(Math.max(z, Z)); j++)
          grid.get(i * 65536 + j)?.push(seg);
    }
    const [U, V] = id.split("-").map(Number);
    const ox = (U - 3504) * span,
      oz = (V - 1736) * span;
    for (const [w, a, b, c, d, f = 0] of rows("lanes/" + id)) {
      if (
        !(w > 0 && w <= 10) ||
        f & BRIDGE ||
        c === undefined ||
        d === undefined
      )
        continue;
      const x = ox + scale * a,
        z = oz + scale * b,
        X = ox + scale * c,
        Z = oz + scale * d;
      const segment = [crossWidth(w, f), x, z, X, Z];
      for (let i = cell(Math.min(x, X)); i <= cell(Math.max(x, X)); i++)
        for (let j = cell(Math.min(z, Z)); j <= cell(Math.max(z, Z)); j++)
          grid.get(i * 65536 + j)?.push(segment);
    }
  }
  let encoded = "";
  for (const [, x, z] of lamps) {
    const nearby = new Set();
    for (let i = cell(x - 16); i <= cell(x + 16); i++)
      for (let j = cell(z - 16); j <= cell(z + 16); j++)
        for (const way of grid.get(i * 65536 + j)) nearby.add(way);
    const aim = nearestLightFace(x, z, [...nearby]);
    counts[aim?.scale ?? 0]++;
    encoded += encodeAim(aim);
  }
  total += lamps.length;
  table[key] = [lampPage(lamps), encoded];
}
if (process.argv.includes("--write"))
  writeFileSync(path, JSON.stringify(table, null, 2) + "\n");
else deepStrictEqual(JSON.parse(readFileSync(path)), table);
console.log({
  pages: Object.keys(table).length,
  total,
  unassigned: counts[0],
  small: counts[1],
  medium: counts[2],
  large: counts[3],
});
