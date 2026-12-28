// Sparse pedestrian context for the local road renderer. Read the existing
// graphs without changing them. Resolve the CSR join *before*
// reducing precision. Do not use the "footpath" bit alone for this job: it
// also occurs on roads with a sidewalk attached.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import { Network } from "../../foot.ts";
import { readRoadIndex } from "../../walk-info.ts";
import { project } from "./courses.mjs";
const dest = process.argv[2];
if (!dest) throw Error("Provide a new output directory");
mkdirSync(dest, { recursive: true });
const tiles = new Map();
const unpack = (name) =>
  Uint8Array.from(gunzipSync(readFileSync("public/" + name + ".bin"))).buffer;
let duplicates = 0,
  collapsed = 0;
for (let i = 0; i < 4; i++) {
  const graph = new Network(unpack("walk-" + i));
  const notes = await readRoadIndex(unpack("walk-info-" + i), graph);
  // Only return the material/road type and unpaved flag. Keep names,
  // schools, per-node controls, graph direction and routing data out.
  const point = (j) =>
    project({ lon: graph.xy[2 * j] / 1e6, lat: graph.xy[2 * j + 1] / 1e6 });
  for (let a = 0; a < graph.n; a++) {
    for (let edge = graph.offsets[a]; edge < graph.offsets[a + 1]; edge++) {
      if (!(graph.attributes[edge] & 13)) continue;
      const bits = notes([edge])[0].flags & 15;
      const kind = bits & 7;
      if (kind < 1 || kind > 3) continue;
      const b = graph.edges[edge];
      const start = point(Math.min(a, b)),
        end = point(Math.max(a, b));
      const u = Math.floor((start.x + end.x) / 256),
        v = Math.floor((start.z + end.z) / 256);
      const id = 3504 + u + "-" + (1736 + v);
      if (!tiles.has(id)) tiles.set(id, new Map());
      const x = Math.round((start.x - 128 * u) * 256),
        z = Math.round((start.z - 128 * v) * 256);
      const dx = Math.round((end.x - 128 * u) * 256) - x,
        dz = Math.round((end.z - 128 * v) * 256) - z;
      if (!dx && !dz) {
        collapsed++;
        continue;
      }
      const key = [x, z, dx, dz].join();
      const map = tiles.get(id);
      if (map.has(key)) {
        duplicates++;
        if (map.get(key)?.[4] !== bits) map.set(key, null);
      } else map.set(key, [x, z, dx, dz, bits]);
    }
  }
}
// Walking already falls back to a separate, unmarked path off the
// vehicle grid. Send simple paths only where a nearby motor road might
// win the match. Include all steps, crossings and unpaved footways.
// Use segment coordinates in 1/256 scene units. The largest diagonal
// of a cell is little over 3 m. Same-cell proximity is only a *filter*,
// the renderer still requires an oriented sub-metre match.
function ambiguity(id) {
  const [u, v] = id.split("-").map(Number);
  const cells = new Set();
  const visit = (x, z, dx, dz, fn) => {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 4));
    for (let i = 0; i <= n; i++) {
      const a = Math.floor((x + (dx * i) / n) / 8);
      const b = Math.floor((z + (dz * i) / n) / 8);
      if (fn(a * 65536 + b)) return true;
    }
    return false;
  };
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++) {
      const name = "public/lanes/" + (u + i) + "-" + (v + j) + ".bin";
      if (!existsSync(name)) continue;
      const rows = JSON.parse(gunzipSync(readFileSync(name)));
      for (const [kind, x, z, X, Z] of rows) {
        if (kind < 0) continue;
        const a = x + i * 16384,
          b = z + j * 16384,
          c = X + i * 16384,
          d = Z + j * 16384;
        if (
          Math.min(a, c) > 16640 ||
          Math.max(a, c) < -256 ||
          Math.min(b, d) > 16640 ||
          Math.max(b, d) < -256
        )
          continue;
        visit(2 * a, 2 * b, 2 * (c - a), 2 * (d - b), (key) => {
          cells.add(key);
        });
      }
    }
  const near = (key) => {
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        if (cells.has(key + i * 65536 + j)) return true;
      }
    return false;
  };
  return ([x, z, dx, dz, bits]) => bits !== 1 || visit(x, z, dx, dz, near);
}
const summary = {
  tiles: 0,
  kinds: [0, 0, 0, 0],
  bytes: 0,
  max: 0,
  duplicates,
  collapsed,
};
for (const [id, records] of tiles) {
  const rows = [...records.values()].filter(Boolean).filter(ambiguity(id));
  if (!rows.length) continue;
  for (const row of rows) summary.kinds[row[4] & 7]++;
  const payload = gzipSync(JSON.stringify([1, id, rows]), { level: 9 });
  writeFileSync(dest + "/" + id + ".bin", payload);
  summary.tiles++;
  summary.bytes += payload.byteLength;
  summary.max = Math.max(summary.max, payload.byteLength);
}
console.log(summary);
