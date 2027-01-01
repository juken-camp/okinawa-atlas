import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { decodePeaks } from "../drive/park-peaks.ts";
import { crownDensity, crownHeight } from "../drive/canopy.ts";

const json = (path) => JSON.parse(readFileSync(path));
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const reviewed = json("scripts/garden-photos.json");
const local = json("ortho.json").filter((k) => k.startsWith("17/"));
const photos = new Set([...local, ...reviewed.extra]);

test("庭の写真索引は地理院写真と既存の追加照合記録に一致する", () => {
  assert.equal(local.length, 783);
  assert.equal(photos.size, local.length + reviewed.extra.length);
  assert.deepEqual(reviewed.extra, [...reviewed.extra].sort());
  const archive = [
    json("scripts/park-photos.json"),
    json("scripts/parking-photos.json"),
    json("scripts/roof-finish-audit.json").additionalInput,
  ];
  const manifest = {};
  for (const key of [...photos].sort()) {
    const hashes = archive.map((m) => m[key]).filter(Boolean);
    if (!reviewed.extra.includes(key))
      hashes.push(digest(readFileSync("public/ortho/" + key + ".jpg")));
    assert.equal(new Set(hashes).size, 1, "写真の版が異なります " + key);
    manifest[key] = hashes[0];
  }
  assert.equal(
    digest(JSON.stringify(manifest, null, 2) + "\n"),
    reviewed.photosSha256,
  );
});

test("庭用の高さと写真は全区画で中心位置、写真の緑と近傍密度を満たす", () => {
  const folder = "public/garden-canopy/";
  const manifest = json(folder + "sources.json");
  const counts = json("drive/garden-crowns.json");
  const keys = Object.keys(manifest).sort();
  assert.deepEqual(Object.keys(counts).sort(), keys);
  assert.deepEqual(
    readdirSync(folder)
      .filter((f) => f.endsWith(".bin"))
      .sort(),
    keys.map((k) => k + ".bin"),
  );
  let total = 0;
  for (const key of keys) {
    const [n, size, hash] = manifest[key];
    const packed = readFileSync(folder + key + ".bin");
    const bytes = gunzipSync(packed);
    assert.equal(packed.length, size);
    assert.equal(digest(bytes), hash);
    assert.equal(counts[key], n);
    const { words, foliage } = decodePeaks(key, bytes, n);
    const [east, south] = key.split("-").map(Number);
    for (let j = 0; j < n; j++) {
      const w = words[j],
        code = (w & 63) << 2;
      const tx = east * 32 + ((w >>> 14) & 31);
      const ty = south * 32 + (w >>> 27);
      assert.ok(photos.has("17/" + tx + "/" + ty));
      assert.ok(crownHeight(code) >= 4 && crownHeight(code) <= 12);
      assert.ok(crownDensity(code) >= 1);
      const photo = foliage[j] >> 4,
        adjacent = foliage[j] & 15;
      assert.ok(photo >= 1 && photo <= 3);
      assert.ok(adjacent >= 4 && adjacent <= 8);
    }
    total += n;
  }
  assert.equal(total, 11018);
});
