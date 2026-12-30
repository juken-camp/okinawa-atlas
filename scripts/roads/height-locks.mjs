// Compare all recorded b2/t1 centre lines and immediate flanks. These
// are synthetic sweeps over stored geometry, not held-out trips.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { sharedTerrain, terrain } from "./geometry.mjs";
import { earthworkFor } from "../../drive/roads/earthwork-field.ts";
import { passFor, portalLevels } from "../../drive/roads/bores.ts";
import files from "../../drive/roads/tiles.json" with { type: "json" };

// Run all original exact island-height comparisons before repeating
// them with selected long tunnels coupled at both ends, with and
// without the optional hillside model.
for (const { portalPairs, hillside } of [
  { portalPairs: false, hillside: false },
  { portalPairs: true, hillside: false },
  { portalPairs: false, hillside: true },
  { portalPairs: true, hillside: true },
])
  for (const family of ["b2", "t1"]) {
    const seen = new Set();
    const result = {
      family,
      portalPairs,
      hillside,
      converted: 0,
      f1: 0,
      fallback: 0,
      samples: 0,
      paired: 0,
      adjustedSamples: 0,
    };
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
          adjusted = sharedTerrain(area, path, [], { portalPairs, hillside });
        if (earthworkFor(adjusted)) {
          result.f1++;
          continue;
        }
        if (adjusted === raw) {
          result.fallback++;
          continue;
        }
        result.converted++;
        const paired = family === "t1" && passFor(adjusted)?.matches(record);
        const old = family === "t1" && portalLevels(record, raw);
        const now = family === "t1" && portalLevels(record, adjusted);
        if (paired) {
          result.paired++;
          assert.ok(old?.reliable && now?.reliable, id);
          const [a, b] = record.terrain;
          assert.equal(a[1], b[1]);
          assert.ok(a[1] <= 2 && a[2] <= 1 && b[2] <= 1);
          const left = now.road(0) - a[0],
            right = now.road(now.length) - b[0];
          assert.ok(Math.abs(left - right) < 0.01, id);
          assert.ok(Math.max(Math.abs(left), Math.abs(right)) <= 1.501, id);
        } else if (family === "t1") {
          const ends = (p) => p && [p.road(0), p.road(p.length), p.reliable];
          assert.deepEqual(ends(now), ends(old), id);
        }
        function check(x, z, m, offset) {
          const before = raw(x, z),
            after = adjusted(x, z);
          if (!paired) {
            assert.equal(after, before, JSON.stringify({ family, id, x, z }));
            result.samples++;
            return;
          }
          // Do not open a new hole above an interior section. Only the
          // selected pair may move, in the same direction as its valley.
          assert.ok(
            after > 0 && after <= before && (before - after) * 69 <= 58.01,
            id,
          );
          if (!offset && m >= 35 && m <= now.length - 35) {
            const previous = 69 * before - old.road(m);
            assert.ok(
              69 * after - now.road(m) >= Math.min(4.6, previous) - 0.01,
              id,
            );
          }
          result.adjustedSamples++;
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
              check(
                a.x + (dx * j) / n + dz * r,
                a.z + (dz * j) / n - dx * r,
                a.m + ((b.m - a.m) * j) / n,
                off,
              );
            }
          }
        }
      }
    }
    assert.ok(result.samples > 0);
    assert.equal(result.paired, family === "b2" || !portalPairs ? 0 : 4);
    assert.equal(
      result.samples + result.adjustedSamples,
      family === "b2" ? 19380 : 38775,
    );
    console.log(JSON.stringify(result));
  }
