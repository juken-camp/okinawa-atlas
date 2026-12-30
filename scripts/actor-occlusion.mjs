// Run with Node 24 and Blender 4.3. Use the actual fitted garments and
// all twelve absolute walk poses. No second version of the rig is needed.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import assert from "node:assert/strict";
import * as T from "three";
import { actorChecksum, readActorShade } from "../drive/actor-surface.ts";
import { pedestrians } from "../drive/pedestrians.ts";

const root = "public/kokusai/";
const body = Uint8Array.from(
  gunzipSync(readFileSync(root + "walkers.bin")),
).buffer;
const group = new T.Group();
pedestrians(
  group,
  () => 0,
  () => 0,
  () => false,
  new T.MeshBasicMaterial(),
  { body, shadows: [] },
  Array.from({ length: 4 }, () => new T.Texture()),
);
const temp = mkdtempSync(join(tmpdir(), "actor-occlusion-"));
try {
  const header = Buffer.alloc(16);
  header.writeUInt32LE(0x314f414d);
  const bytes = new DataView(body);
  let start = 0;
  for (let i = 0; i < 4; i++) {
    const g = group.children[i].geometry;
    const n = g.attributes.position.count;
    header.writeUInt16LE(n, 8 + 2 * i);
    assert.equal(bytes.getUint32(start, true), n);
    const tags = Array.from({ length: n }, (_, j) =>
      bytes.getUint8(start + 8 + 12 * j + 11),
    );
    writeFileSync(
      join(temp, i + ".json"),
      JSON.stringify({
        tags,
        uv: Array.from(g.attributes.uv.array),
        faces: Array.from(g.index.array),
        poses: g.morphAttributes.position.map((a) => Array.from(a.array)),
      }),
    );
    start += 8 + 12 * n + 2 * g.index.count;
  }
  assert.equal(start, body.byteLength);
  const job = spawnSync(
    "blender",
    [
      "--background",
      "--factory-startup",
      "--disable-autoexec",
      "--threads",
      "1",
      "--python-exit-code",
      "1",
      "--python",
      "scripts/actor-occlusion.py",
      "--",
      temp,
    ],
    { stdio: "inherit" },
  );
  if (job.error) throw job.error;
  assert.equal(job.status, 0);
  const chunks = [header];
  for (let i = 0; i < 4; i++) {
    const levels = readFileSync(join(temp, i + ".bin"));
    assert.equal(levels.length, header.readUInt16LE(8 + 2 * i));
    const packed = Buffer.alloc(Math.ceil(levels.length / 2));
    levels.forEach((v, j) => {
      assert.ok(v <= 15);
      packed[j >> 1] |= v << (4 * (j & 1));
    });
    chunks.push(packed);
  }
  const result = Buffer.concat(chunks);
  result.writeUInt32LE(actorChecksum(body, result.subarray(8)), 4);
  assert.equal(readActorShade(body, Uint8Array.from(result).buffer).length, 4);
  writeFileSync(root + "walker-occlusion.bin", result);
  console.log("walker-occlusion.bin", result.length);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
