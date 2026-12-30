// Decode the public assets with the same production readers. Writes only to a caller-specified working directory.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import { decodeStreets, buildings } from "../street-source.ts";
import { readSettlement } from "../drive/settlements.ts";
import { catalog } from "../catalog.ts";
import { Network } from "../foot.ts";
import { streetStamp } from "../street-gsi-index.ts";
const folder = process.argv[2];
if (!folder) throw Error("Supply a scratch directory.");
mkdirSync(folder, { recursive: true });
const save = (name, rows) =>
  writeFileSync(
    folder + "/" + name + ".json.gz",
    gzipSync(JSON.stringify(rows), { level: 2 }),
  );
const hashes = {};
function raw(file) {
  let b = readFileSync(file);
  hashes[file] = createHash("sha256").update(b).digest("hex");
  return b;
}
function bin(path) {
  return Uint8Array.from(gunzipSync(raw(path))).buffer;
}
const detail = JSON.parse(raw("detail-index.json"));
const stamps = {};
const seen = new Set(),
  obstacles = new Set();
const streets = {},
  grounds = [],
  markers = [],
  yards = [],
  osm = [],
  supplement = [];
// The minimum display widths in street-symbols.ts. Tagged widths take precedence.
const width = {
  private: 2,
  aisle: 2.6,
  lane: 2.7,
  service: 3.4,
  local: 4.8,
  minor: 5.5,
  tertiary: 8.5,
  secondary: 10,
  primary: 12,
  trunk: 14,
  motorway: 14,
  cycleway: 2.3,
  pedestrian: 4,
  footway: 1.9,
  path: 1.5,
  steps: 1.9,
  crossing: 3,
  rail: 4,
  mono: 4.5,
};
for (const key of detail) {
  const data = decodeStreets(key, bin("public/streets/" + key + ".bin"));
  stamps[key] = streetStamp(data);
  for (const r of data) {
    const obstacle = buildings.includes(r.kind) || r.kind === "schoolyard";
    const id = obstacle ? r.id : r.kind + ":" + r.id;
    const history = obstacle ? obstacles : seen;
    if (history.has(id)) continue;
    history.add(id);
    const pts = Array.from(r.points, (p) => Math.round(p * 512));
    if (obstacle) {
      assert(pts.length >= 6);
      if (r.kind === "schoolyard") yards.push(pts);
      else if (r.kind === "gsi") supplement.push(pts);
      else osm.push(pts);
    } else if (
      ["parking", "park", "garden", "pool", "sports"].includes(r.kind) &&
      pts.length >= 6
    )
      grounds.push(pts);
    else if (pts.length === 2) markers.push(pts);
    else if (r.kind in width) {
      const val = Math.min(32, Math.max(0.9, r.measure || width[r.kind]));
      (streets[r.kind] ??= []).push([val, pts]);
    } else throw Error(r.kind);
  }
}
for (const [k, v] of Object.entries({
  grounds,
  markers,
  schools: yards,
  osm,
  supplement,
}))
  save(k, v);
for (const [k, v] of Object.entries(streets)) save("lines-" + k, v);
save("stamps", stamps);
save("line-types", Object.keys(streets).sort());
const districts = JSON.parse(raw("scripts/settlements-audit.json")).files;
const byKey = {};
for (const [k, [count, size, expected]] of Object.entries(districts)) {
  const file = "public/settlements/" + k + ".bin";
  const data = bin(file);
  assert.equal(hashes[file], expected);
  const rows = [];
  const shapes = readSettlement(data, k, count, (row, front, code) =>
    rows.push([code, row.slice(1).map((x) => x * 2)]),
  );
  assert.equal(shapes.length, count);
  byKey[k] = rows;
}
save("candidates", byKey);
const centers = catalog.map(({ slug, lat, lon }) => [
  slug,
  (((lon + 180) / 360) * 32768 - 28032) * 4096,
  ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * 16384 -
    13888) *
    4096,
  (40075017 / 32768 / 4096) * Math.cos((lat * Math.PI) / 180),
]);
save("centers", centers);
for (let i = 0; i < 4; i++) {
  const w = new Network(bin("public/walk-" + i + ".bin"));
  const numbers = new Uint32Array([w.n, w.edges.length]);
  writeFileSync(
    folder + "/walk-" + i + ".dat",
    Buffer.concat(
      [numbers, w.xy, w.offsets, w.edges].map((a) =>
        Buffer.from(a.buffer, a.byteOffset, a.byteLength),
      ),
    ),
  );
}
raw("public/districts.bin");
save("hashes", hashes);
console.log(
  "z14 cells",
  detail.length,
  "districts",
  Object.keys(byKey).length,
  "schools",
  centers.length,
  "buildings",
  osm.length,
  "school supplement",
  supplement.length,
);
