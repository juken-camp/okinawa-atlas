// Offline agreement diagnostic, NOT a ground-truth accuracy score. All
// photos are already in the checkout. Requires ImageMagick 6, Node >=24.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import ortho from "../ortho.json" with { type: "json" };
import { photoCover, habitat } from "../cover.ts";
const results = new Map();
let last,
  world,
  tiles = 0;
for (const file of ortho) {
  const [zoom, x, z] = file.split("/").map(Number);
  if (zoom !== 17) continue;
  const id = Math.floor(x / 32) + "-" + Math.floor(z / 32);
  if (id !== last) {
    world = gunzipSync(readFileSync("public/land/" + id + ".bin"));
    last = id;
  }
  const pixels = new Uint8ClampedArray(
    execFileSync("convert", [
      "public/ortho/" + file + ".jpg",
      "-depth",
      "8",
      "rgba:-",
    ]),
  );
  if (pixels.length !== 256 * 256 * 4) throw Error(file);
  const old = photoCover(pixels),
    next = photoCover(pixels, 256);
  tiles++;
  for (let j = 0; j < 256; j++) {
    for (let i = 0; i < 256; i++) {
      const k = j * 256 + i;
      const biome =
        world[((z % 32) * 32 + (j >> 3)) * 1024 + (x % 32) * 32 + (i >> 3)];
      if (!results.has(biome))
        results.set(biome, { pixels: 0, old: 0, next: 0 });
      const stat = results.get(biome);
      stat.pixels++;
      if (habitat(biome, 0, old[k])) stat.old++;
      if (habitat(biome, 0, next[k])) stat.next++;
    }
  }
}
console.log("GSI z17 photographs", tiles);
console.table(Object.fromEntries(results));
