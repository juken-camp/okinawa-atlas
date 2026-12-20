// Pass a cache directory containing the selected GSI z15 tiles. No browser
// coordinates are used. A tile's buffer must not create duplicates at seams.
import { readFileSync } from "node:fs";
import { outlines } from "../infill.ts";
import tiles from "./frontage-tiles.json" with { type: "json" };
const rows = [];
for (const [u, v] of tiles) {
  const file = process.argv[2] + "/" + u + "-" + v + ".pbf";
  const result = outlines(readFileSync(file), u, v);
  for (const group of result.values())
    for (const [h, ...coords] of group) {
      const xs = coords.filter((_, i) => !(i % 2)),
        ys = coords.filter((_, i) => i % 2);
      const owns = (a) =>
        Math.min(...a) + Math.max(...a) >= 0 &&
        Math.min(...a) + Math.max(...a) < 4096;
      if (owns(xs) && owns(ys))
        rows.push([
          h,
          ...coords.map((p, i) => Math.round(p) + (i % 2 ? v : u) * 2048),
        ]);
    }
}
process.stdout.write(JSON.stringify(rows));
