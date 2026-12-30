// Compare each coarse aid against the full 8-by-8 block in the existing
// urban DEM (scripts/twin.py). Keep just the median decimetres in cells
// where even the highest local sample refutes the suggested crest.
// No imagery, new fetch or inference outside the source coverage.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import files from "../../drive/roads/tiles.json" with { type: "json" };

export function levelGround() {
  const data = gunzipSync(readFileSync("public/naha-dem.bin"));
  if (data.length !== 1536 * 1280 * 2)
    throw Error("unexpected urban DEM dimensions");
  const terrain = new Int16Array(data.buffer, data.byteOffset, data.length / 2);
  for (let i = 1; i < terrain.length; i++)
    if (i % 1536) terrain[i] += terrain[i - 1];
  const rows = [];
  for (const id of files.h1) {
    const [column, line] = id.split("-").map(Number);
    const a = 64 * (column - 7008),
      b = 64 * (line - 3472);
    if (a + 64 <= -496 || a >= -304 || b + 64 <= 288 || b >= 448) continue;
    // Read the integer cell before the sub-cell offset. Keep the compiler
    // independent of ground.ts, which imports the generated file.
    const [version, key, packed] = JSON.parse(
      gunzipSync(readFileSync("public/roads/h1/" + id + ".bin")),
    );
    if (version !== 1 || key !== id || packed.length % 2)
      throw Error("invalid ground page " + id);
    let index = -1;
    for (let k = 0; k < packed.length; k += 2) {
      index += packed[k];
      const x = a + (index >> 12),
        z = b + ((index >> 6) & 63);
      const coarse = packed[k + 1];
      const u = (x + 496) * 8,
        v = (z - 288) * 8;
      if (u < 0 || u >= 1536 || v < 0 || v >= 1280) continue;
      const block = [];
      for (let i = 0; i < 8; i++)
        for (let j = 0; j < 8; j++) block.push(terrain[(v + i) * 1536 + u + j]);
      const min = Math.min(...block),
        max = Math.max(...block);
      // Low, nearly level ground only. Require all 64 samples, exclude
      // the waterline and high relief, and a 1.5 m clear contradiction.
      if (min < 15 || max > 150 || max - min > 25 || coarse - max < 15)
        continue;
      block.sort((a, b) => a - b);
      rows.push([x * 65536 + z, Math.round((block[31] + block[32]) * 0.5)]);
    }
  }
  return Object.fromEntries(rows.sort(([a], [b]) => a - b));
}

if (import.meta.main) console.log(JSON.stringify(levelGround(), null, 2));
