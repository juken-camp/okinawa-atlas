// Compact subsets of the existing wayside tiles. Preserve the row index
// and the exact decimetres so this is a lossless join, not a new survey.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";

export function lightPage(file) {
  const [a, b] = file.split("-").map(Number);
  const rows = JSON.parse(
    gunzipSync(readFileSync("public/wayside/" + file + ".bin")),
  );
  const data = [];
  for (const [i, [kind, x, z]] of rows.entries()) {
    if (kind !== "light") continue;
    const u = Math.round(x * 10) - (a - 3504) * 88320;
    const v = Math.round(z * 10) - (b - 1736) * 88320;
    assert.ok(u >= 0 && v >= 0 && u < 88320 && v < 88320);
    assert.equal((u + (a - 3504) * 88320) / 10, x);
    assert.equal((v + (b - 1736) * 88320) / 10, z);
    data.push([i, u, v]);
  }
  return [1, file, data];
}
if (import.meta.main) {
  const dir = "public/roads/p1/";
  const check = process.argv.includes("--check");
  if (!check) mkdirSync(dir, { recursive: true });
  let count = 0,
    bytes = 0;
  const names = [];
  for (const f of readdirSync("public/wayside")
    .filter((x) => x.endsWith(".bin"))
    .sort()) {
    const p = lightPage(f.slice(0, -4));
    if (!p[2].length) continue;
    names.push(f);
    if (!check)
      writeFileSync(dir + f, gzipSync(JSON.stringify(p), { level: 9 }));
    const raw = readFileSync(dir + f);
    assert.deepEqual(JSON.parse(gunzipSync(raw)), p);
    count += p[2].length;
    bytes += raw.length;
  }
  assert.deepEqual(readdirSync(dir).sort(), names);
  console.log({ pages: names.length, count, bytes });
}
