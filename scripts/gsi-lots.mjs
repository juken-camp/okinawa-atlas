// Extract building polygons near school coordinates from GSI's experimental
// vector tiles. Cache only the input necessary to recheck the supplement.
// node scripts/gsi-lots.mjs <temporary work directory>
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { gzipSync, gunzipSync } from "node:zlib";
import { VectorTile, classifyRings } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { catalog } from "../catalog.ts";
import { decodeStreets, buildings } from "../street-source.ts";
const run = promisify(execFile),
  dir = process.argv[2];
if (!dir) throw Error("Choose an output directory");
mkdirSync(dir, { recursive: true });
const n = 2 ** 15;
const centres = catalog.map(({ slug, lat, lon }) => [
  slug,
  ((lon + 180) / 360) * n,
  ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * n) / 2,
  (40075017 / n) * Math.cos((lat * Math.PI) / 180),
]);
const targets = new Set();
for (const [, x, y, metres] of centres) {
  // Include enough overlap to reject clipped buildings at the outer edge.
  const d = 550 / metres;
  for (let i = Math.floor(x - d); i <= Math.floor(x + d); i++)
    for (let j = Math.floor(y - d); j <= Math.floor(y + d); j++) {
      if (
        Math.hypot(
          Math.max(0, i - x, x - i - 1),
          Math.max(0, j - y, y - j - 1),
        ) <= d
      )
        targets.add(i + "-" + j);
    }
}
const streets = new Set(
  [...targets].map((k) =>
    k
      .split("-")
      .map((i) => Math.floor(i / 2))
      .join("-"),
  ),
);
const seen = new Set();
const local = [];
for (const key of streets) {
  const file = "public/streets/" + key + ".bin";
  if (!existsSync(file)) continue;
  const data = decodeStreets(
    key,
    Uint8Array.from(gunzipSync(readFileSync(file))).buffer,
  );
  for (const row of data) {
    if (row.kind === "gsi" || seen.has(row.id) || row.points.length === 2)
      continue;
    seen.add(row.id);
    const build = buildings.includes(row.kind);
    if (
      !build &&
      ![
        "trunk",
        "primary",
        "secondary",
        "tertiary",
        "local",
        "minor",
        "motorway",
        "service",
        "footway",
        "steps",
        "path",
      ].includes(row.kind)
    )
      continue;
    const pts = Array.from(row.points, (v, i) =>
      Math.round((v / 16 + (i % 2 ? 868 : 1752) * 16) * 4096),
    );
    if (
      !centres.some(
        ([, x, y, m]) =>
          Math.hypot(
            Math.max(
              0,
              row.x0 / 16 + 1752 * 16 - x,
              x - 1752 * 16 - row.x1 / 16,
            ),
            Math.max(0, row.y0 / 16 + 868 * 16 - y, y - 868 * 16 - row.y1 / 16),
          ) *
            m <=
          620,
      )
    )
      continue;
    local.push([build ? 1 : 0, pts]);
  }
}
writeFileSync(dir + "/osm.json.gz", gzipSync(JSON.stringify(local)));
writeFileSync(dir + "/schools.json", JSON.stringify(centres));
writeFileSync(dir + "/targets.json", JSON.stringify([...targets].sort()));
console.log("Source tiles", targets.size, "OSM features", local.length);
let done = 0,
  failed = 0;
for (const key of [...targets].sort()) {
  const [x, y] = key.split("-").map(Number);
  const file = dir + "/" + key + ".json.gz";
  if (existsSync(file)) {
    done++;
    continue;
  }
  try {
    const url =
      "https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/15/" +
      x +
      "/" +
      y +
      ".pbf";
    const { stdout } = await run(
      "curl",
      [
        "--compressed",
        "--fail",
        "--silent",
        "--show-error",
        "--max-time",
        "20",
        "--retry",
        "2",
        url,
      ],
      { encoding: "buffer", maxBuffer: 5000000 },
    );
    const tile = new VectorTile(new PbfReader(stdout));
    const l = tile.layers.building;
    const rows = [];
    for (let i = 0; i < (l?.length || 0); i++) {
      const f = l.feature(i);
      const code = f.properties.ftCode;
      if (f.type !== 3 || ![3101, 3102, 3103].includes(code)) continue;
      for (const poly of classifyRings(f.loadGeometry())) {
        const rings = poly.map((ring) =>
          ring.flatMap((p) => [
            Math.round((4096 * p.x) / l.extent),
            Math.round((4096 * p.y) / l.extent),
          ]),
        );
        rows.push([code, rings]);
      }
    }
    writeFileSync(file, gzipSync(JSON.stringify(rows)));
    if (++done % 25 === 0) console.log("loaded", done);
  } catch (e) {
    console.error("Could not read", key, e.message.slice(-160));
    failed++;
  }
}
console.log(done, "complete", failed, "failed");
if (failed) process.exitCode = 1;
