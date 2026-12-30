// Extract only closed, uncut GSI 無壁舎 areas. ftCode also occurs on
// separate outline *lines*. Including both silently drops most of the
// buildings when testing for conflicts. This step never downloads tiles.
import { VectorTile, classifyRings } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const read = (name) => JSON.parse(readFileSync("scripts/" + name + ".json"));
const keys = new Set([
  ...Object.keys(read("settlements-audit").inputs),
  ...Object.keys(read("firm-extra-tiles")),
]);
const folder = process.argv[2];
if (!folder || !keys.size)
  throw Error(
    "Specify a dedicated directory with raw/<x>-<y>.pbf vector tiles",
  );
const manifest = {},
  buildings = {};
let lines = 0,
  areas = 0,
  complete = 0;
for (const k of [...keys].sort()) {
  if (!/^\d{5}-\d{5}$/.test(k)) throw Error(k);
  const file = join(folder, "raw", k + ".pbf");
  const input = readFileSync(file);
  const bytes = input[0] === 31 && input[1] === 139 ? gunzipSync(input) : input;
  manifest[k] = createHash("sha256").update(bytes).digest("hex");
  const layer = new VectorTile(new PbfReader(bytes)).layers.building;
  if (!layer) continue;
  if (layer.extent !== 4096) throw Error("Unexpected extent " + file);
  for (let id = 0; id < layer.length; id++) {
    const f = layer.feature(id),
      code = Number(f.properties.ftCode);
    if (code !== 3111 && code !== 3112) continue;
    if (f.type === 2) lines++;
    if (f.type !== 3) continue;
    areas++;
    const shape = classifyRings(f.loadGeometry());
    // Exclude compound sites and inner courtyards instead of bridging them.
    if (shape.length !== 1 || shape[0].length !== 1) continue;
    const ring = shape[0][0];
    if (!ring.length || !ring[0].equals(ring.at(-1))) continue;
    const flat = ring.slice(0, -1).flatMap((p) => [p.x, p.y]);
    if (flat.some((n) => !Number.isInteger(n) || n <= 0 || n >= 4096)) continue;
    (buildings[k] ??= []).push([id, code, ...flat]);
    complete++;
  }
}
const content = { manifest, buildings, lines, areas, complete };
writeFileSync(
  join(folder, "shelter-shapes.json.gz"),
  gzipSync(JSON.stringify(content)),
);
console.log(
  "GSI inputs",
  keys.size,
  "outlines ignored",
  lines,
  "polygons",
  areas,
  "complete",
  complete,
);
