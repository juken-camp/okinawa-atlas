// Derive a small reservation list for mapped trees, hedges, lights and
// furniture. Runtime vegetation is separate, via earthworkCut. Inputs
// and output © OpenStreetMap contributors, ODbL. See docs/roads/SOURCES.md.
// node scripts/roads/shore-fixtures.mjs > drive/roads/shore-fixtures.json
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import pages from "../../drive/wayside.json" with { type: "json" };
const read = (p) => JSON.parse(gunzipSync(readFileSync("public/" + p)));
const lines = new Map();
for (const file of readdirSync("public/roads/h1").sort()) {
  if (!file.endsWith(".bin")) continue;
  const id = file.slice(0, -4);
  // Read directed edges directly so regeneration works without the output
  // JSON and without importing the renderer that consumes it.
  const [version, name, , , edges] = read("roads/h1/" + file);
  if (version !== 1 || name !== id || !Array.isArray(edges) || edges.length % 4)
    throw Error("invalid h1 page " + id);
  const [col, row] = id.split("-").map(Number);
  for (let i = 0; i < edges.length; i += 4) {
    const x = (col - 7008) * 64 + edges[i] / 32,
      z = (row - 3472) * 64 + edges[i + 1] / 32;
    const u = edges[i + 2] / 32,
      v = edges[i + 3] / 32;
    const key = Math.floor(x + u * 0.5) * 65536 + Math.floor(z + v * 0.5);
    if (!lines.has(key)) lines.set(key, []);
    lines.get(key).push({ x, z, u, v, len: u * u + v * v });
  }
}
// Sample every 3 m, retaining the whole feature. A 10 m taper and one
// 4.88 m cell diagonal fit inside 18 m, even at the sampling midpoint.
function close(x, z) {
  const id = Math.floor(x) * 65536 + Math.floor(z);
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++) {
      const rows = lines.get(id + i * 65536 + j);
      if (!rows) continue;
      for (const e of rows) {
        const a = x - e.x,
          b = z - e.z;
        const t = Math.max(0, Math.min(1, (a * e.u + b * e.v) / e.len));
        if ((a - t * e.u) ** 2 + (b - t * e.v) ** 2 < (18 / 69) ** 2)
          return true;
      }
    }
  return false;
}
const output = [];
for (const id of pages) {
  for (const [kind, x, z, a = x, b = z] of read("wayside/" + id + ".bin")) {
    if (kind === "coast") continue;
    const u = a - x,
      v = b - z,
      n = Math.max(1, Math.ceil(Math.hypot(u, v) / 3));
    for (let k = 0; k <= n; k++)
      if (close((x + (u * k) / n) / 69, (z + (v * k) / n) / 69)) {
        output.push(
          (u || v ? [x, z, u, v] : [x, z]).map((q) => Math.round(q * 10)),
        );
        break;
      }
  }
}
console.log(JSON.stringify(output));
