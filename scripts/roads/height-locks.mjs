// Compare all recorded b2/t1 centre lines and immediate flanks. These
// are synthetic sweeps over stored geometry, not held-out trips.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { sharedTerrain, terrain } from "./geometry.mjs";
import { earthworkFor } from "../../drive/roads/earthwork-field.ts";
import { portalLevels } from "../../drive/roads/bores.ts";
import files from "../../drive/roads/tiles.json" with { type: "json" };

for (const family of ["b2", "t1"]) {
  const seen = new Set();
  const result = { family, converted: 0, f1: 0, fallback: 0, samples: 0 };
  for (const id of files[family]) {
    const bytes = readFileSync("public/roads/" + family + "/" + id + ".bin");
    for (const record of JSON.parse(gunzipSync(bytes))[3]) {
      const key = JSON.stringify(record.line);
      if (seen.has(key)) continue;
      seen.add(key);
      const line = record.line.map(([x, z, m]) => ({
        x: x / 128,
        z: z / 128,
        m,
      }));
      const p = line[0];
      const area = files.heightBounds.findIndex(
        ([x, z, X, Z]) => p.x >= x && p.z >= z && p.x < X && p.z < Z,
      );
      assert.ok(area >= 0, id);
      // Double back along short spans to force the same corridor as
      // on a longer trip. Otherwise the 170 m cutoff can hide a fault.
      const path =
        line.length && line.at(-1).m < 200
          ? [
              ...line,
              ...line.slice().reverse(),
              ...line,
              ...line.slice().reverse(),
            ]
          : line;
      const raw = terrain(area),
        adjusted = sharedTerrain(area, path);
      if (earthworkFor(adjusted)) {
        result.f1++;
        continue;
      }
      if (adjusted === raw) {
        result.fallback++;
        continue;
      }
      result.converted++;
      function check(x, z) {
        assert.equal(
          adjusted(x, z),
          raw(x, z),
          JSON.stringify({ family, id, x, z }),
        );
        result.samples++;
      }
      if (family === "t1") {
        const profile = (h) => {
          const levels = portalLevels(record, h);
          return (
            levels && [
              levels.road(0),
              levels.road(levels.length),
              levels.reliable,
            ]
          );
        };
        assert.deepEqual(profile(adjusted), profile(raw), id);
      }
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1],
          b = line[i];
        const dx = b.x - a.x,
          dz = b.z - a.z,
          length = Math.hypot(dx, dz);
        if (!length) continue;
        const n = Math.ceil((length * 69) / 3);
        for (let j = 0; j <= n; j++) {
          for (const off of [-12, -6, 0, 6, 12]) {
            const r = off / (length * 69);
            check(a.x + (dx * j) / n + dz * r, a.z + (dz * j) / n - dx * r);
          }
        }
      }
    }
  }
  assert.ok(result.samples > 0);
  console.log(JSON.stringify(result));
}
