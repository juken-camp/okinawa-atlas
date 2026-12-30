import { readFileSync } from "node:fs";
import {
  skyExposure,
  below,
  step,
  size,
  cells,
  margin,
} from "../drive/sky-exposure.ts";
import { strict as assert } from "node:assert";
import { roofReference } from "./sky-reference.mjs";

const places = process.argv.slice(2);
assert.ok(
  places.length,
  "SKY_JOBS=profile の stations.json を指定してください",
);
const used = new Set();
const samples = [];
for (const path of places) {
  const runs = JSON.parse(readFileSync(path, "utf8"));
  for (const row of runs) {
    const latest = row.skyJobs?.latest;
    if (!latest?.sitesUsed) continue;
    const key = JSON.stringify([latest.origin, latest.heights]);
    if (used.has(key)) continue;
    used.add(key);
    const data = { ...latest, heights: Float32Array.from(latest.heights) };
    const rowSize = size + 2 * margin,
      raw = skyExposure(data);
    assert.equal(data.heights.length, rowSize * rowSize);
    const open = [];
    // Only sample air: probes inside buildings never serve as a reference.
    // Include a layer below grade for neighbourhoods on hills.
    for (let k = 0; k < cells; k++) {
      const y = k * step - below;
      if (y < -4 || y >= data.max) continue;
      for (let j = 0; j < size; j++)
        for (let i = 0; i < size; i++) {
          const p = (j + margin) * rowSize + i + margin;
          if (data.heights[p] > y) continue;
          open.push([i, j, k, y]);
        }
    }
    if (!open.length) continue;
    const count = Math.min(512, open.length);
    const errors = [];
    for (let index = 0; index < count; index++) {
      const [i, j, k, y] =
        open[Math.floor(((index + 0.5) * open.length) / count)];
      const value = roofReference(data, i, j, y, 128);
      const p = 4 * (i + j * size + k * size * size);
      for (let d = 0; d < 4; d++) errors.push(Math.abs(raw[p + d] - value[d]));
    }
    print(row.name, errors);
    samples.push(...errors);
  }
}
assert.ok(samples.length, "有効な屋根記録がありません");
print("合計", samples);
function print(name, e) {
  e.sort((a, b) => a - b);
  console.log(
    name,
    JSON.stringify({
      probes: e.length / 4,
      mae: +(e.reduce((a, b) => a + b, 0) / e.length).toFixed(3),
      p95: +e[Math.floor(0.95 * e.length)].toFixed(3),
      max: +e.at(-1).toFixed(3),
    }),
  );
}
