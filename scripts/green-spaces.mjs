// Reuse the whole OSM rings already distributed with the atlas. Geometry
// only, never addresses or search history. © OSM contributors, ODbL 1.0.
// node scripts/green-spaces.mjs [--write | --check]
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import { deepStrictEqual, ok } from "node:assert/strict";
import { decodeStreets } from "../street-source.ts";
import keys from "../detail-index.json" with { type: "json" };

// street-detail.py reserves these codes for closed ways, including
// playgrounds in "park". It omits the repeated last coordinate.
const classes = ["park", "schoolyard", "sports", "parking", "pool"];
const source = new Map(),
  target = "public/street/green-spaces.bin";
for (const key of keys) {
  const raw = gunzipSync(readFileSync(`public/streets/${key}.bin`));
  for (const feature of decodeStreets(
    key,
    raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength),
  )) {
    if (!classes.includes(feature.kind)) continue;
    ok(feature.points.length >= 6 && !feature.level);
    const previous = source.get(feature.id);
    // Retain the original geometry once, even across tile boundaries.
    if (previous) deepStrictEqual(previous, feature);
    else source.set(feature.id, feature);
  }
}

const sites = [],
  guard = [],
  totals = Object.fromEntries(classes.map((k) => [k, 0]));
for (const f of source.values())
  (classes.indexOf(f.kind) < 2 ? sites : guard).push(f);
const keep = [
  ...sites,
  ...guard.filter((a) =>
    sites.some(
      (b) => a.x1 >= b.x0 && a.x0 <= b.x1 && a.y1 >= b.y0 && a.y0 <= b.y1,
    ),
  ),
];
const data = keep
  .sort((a, b) => a.id - b.id)
  .map(({ id, points, kind }) => {
    totals[kind]++;
    const row = [classes.indexOf(kind) + 1, id];
    // Local street units are 1/512 of a world unit (13.48 cm).
    let x = 0,
      y = 0;
    for (let i = 0; i < points.length; i += 2) {
      const a = Math.round(points[i] * 512),
        b = Math.round(points[i + 1] * 512);
      row.push(a - x, b - y);
      x = a;
      y = b;
    }
    return row;
  });
const bytes = gzipSync(JSON.stringify(data), { level: 9 });
console.log(totals, keep.length, "of", source.size, bytes.length, "bytes");
if (process.argv.includes("--check"))
  deepStrictEqual(JSON.parse(gunzipSync(readFileSync(target))), data);
if (process.argv.includes("--write")) writeFileSync(target, bytes);
