// Offline only. Reuse the animated positions and UVs of the CC0 source.
// The depth map samples ~15 cm. Only distant actors with a small screen footprint reuse these indices for colour.
import { MeshoptSimplifier } from "meshoptimizer";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import assert from "node:assert/strict";
await MeshoptSimplifier.ready;
const root = "public/kokusai/";
const data = gunzipSync(readFileSync(root + "walkers.bin"));
const output = [];
let start = 0;
for (let k = 0; k < 4; k++) {
  const n = data.readUInt32LE(start),
    len = data.readUInt32LE(start + 4);
  start += 8;
  const positions = new Float32Array(n * 3);
  for (let i = 0; i < n; i++, start += 12)
    for (let c = 0; c < 3; c++)
      positions[3 * i + c] = data.readInt16LE(start + 2 * c) / 10000;
  const faces = new Uint32Array(len);
  for (let i = 0; i < len; i++, start += 2) faces[i] = data.readUInt16LE(start);
  const [shadow, err] = MeshoptSimplifier.simplify(
    faces,
    positions,
    3,
    3 * 1050,
    0.022,
    ["ErrorAbsolute"],
  );
  assert.ok(err < 0.023);
  const indices = Buffer.alloc(4 + shadow.length * 2);
  indices.writeUInt16LE(n, 0);
  indices.writeUInt16LE(shadow.length, 2);
  shadow.forEach((v, j) => indices.writeUInt16LE(v, j * 2 + 4));
  output.push(indices);
  console.log(k, len / 3, shadow.length / 3, Math.round(err * 1000) + "mm");
}
assert.equal(start, data.length);
writeFileSync(root + "walker-shadows.bin", Buffer.concat(output));
