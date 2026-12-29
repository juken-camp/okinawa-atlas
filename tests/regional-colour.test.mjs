import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { coverCell, coverKey, photoCover, habitat } from "../drive/cover.ts";

const json = (path) => JSON.parse(readFileSync(path));
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const folder = "public/ground-colour/";
const study = json("scripts/regional-colour-audit.json");
const index = json("drive/ground-colour.json");
const prior = new Set(json("ortho.json"));
const areas = new Set(json("map-index.json"));
function subtile(k, i, j) {
  const [x, y] = k.split("-").map(Number);
  return "14/" + (x * 4 + i) + "/" + (y * 4 + j);
}

test("GSI colour cells preserve all local z14 coverage and are independently decodable, bounded WebP files", () => {
  const sources = new Set(),
    files = Object.keys(index);
  assert.equal(study.layer, "seamlessphoto");
  assert.equal(study.zoom, 14);
  assert.deepEqual(files.sort(), Object.keys(study.cells).sort());
  assert.deepEqual(
    readdirSync(folder).sort(),
    files.map((k) => k + ".webp").sort(),
  );
  let transferred = 0,
    kept = 0;
  for (const key of files) {
    const [mask, old, raw, packed, digest] = study.cells[key];
    assert.ok(areas.has(key) && mask > 0 && mask <= 65535);
    assert.equal(index[key], mask);
    const data = readFileSync(folder + key + ".webp");
    assert.equal(sha(data), digest);
    assert.equal(data.length, packed);
    assert.ok(raw > 0 && packed < 300000);
    transferred += packed;
    assert.equal(data.toString("ascii", 0, 4), "RIFF");
    assert.equal(data.readUInt32LE(4) + 8, data.length);
    assert.equal(data.toString("ascii", 8, 12), "WEBP");
    // Both opaque (VP8) and coverage-masked (extended VP8X + ALPH)
    // files must contain a single 1024 x 1024 frame, never animation.
    let frame = 0,
      alpha = false;
    for (let pos = 12; pos < data.length;) {
      const name = data.toString("ascii", pos, pos + 4);
      const len = data.readUInt32LE(pos + 4);
      pos += 8;
      assert.ok(len && pos + len <= packed);
      if (name === "VP8 ") {
        assert.equal(data.readUInt16LE(pos + 6) & 0x3fff, 1024);
        assert.equal(data.readUInt16LE(pos + 8) & 0x3fff, 1024);
        frame++;
      } else if (name === "ALPH") alpha = true;
      else assert.equal(name, "VP8X");
      pos += len + (len & 1);
    }
    assert.equal(frame, 1);
    assert.equal(alpha, mask !== 65535);
    let n = 0;
    for (let bit = 0; bit < 16; bit++) {
      const name = subtile(key, bit % 4, bit >> 2);
      if (!(mask & (1 << bit))) {
        assert.equal(study.sources[name], undefined);
        assert.ok(!prior.has(name));
        continue;
      }
      assert.match(study.sources[name], /^[a-f0-9]{64}$/);
      assert.ok(!sources.has(name));
      sources.add(name);
      if (!prior.has(name)) continue;
      assert.equal(
        study.sources[name],
        sha(readFileSync("public/ortho/" + name + ".jpg")),
      );
      n++;
    }
    assert.equal(n, old);
    kept += n;
  }
  assert.deepEqual([...sources].sort(), Object.keys(study.sources).sort());
  assert.equal(sources.size - kept, study.additional);
  assert.equal(study.additional + study.unavailable.length, study.candidates);
  assert.equal(transferred, study.bytes);
  assert.ok(
    study.meanError < 3 && study.maxTileError < 5 && study.bytes < 7200000,
  );
  for (const tile of prior) {
    const [z, i, j] = tile.split("/").map(Number);
    if (z === 14 && areas.has(Math.floor(i / 4) + "-" + Math.floor(j / 4)))
      assert.ok(sources.has(tile), tile);
  }
});

test("GSI cells include both ends of region road samples with signed tile offsets, preserving transparent holes", () => {
  let n = 0;
  for (const key of areas) {
    const [u, v] = key.split("-").map(Number);
    const raw = JSON.parse(
      gunzipSync(readFileSync("public/lanes/" + key + ".bin")),
    );
    const checked = new Set();
    for (const row of raw) {
      if (row.length < 5) continue;
      for (const offset of [1, 3]) {
        const x = row[offset],
          z = row[offset + 1];
        if (x < 0 || z < 0 || x >= 16384 || z >= 16384) continue;
        const i = Math.floor(x / 4096),
          j = Math.floor(z / 4096);
        const bit = 4 * j + i;
        if (checked.has(bit)) continue;
        checked.add(bit);
        const sx = (u - 3504) * 128 + x / 128,
          sy = (v - 1736) * 128 + z / 128;
        assert.equal(coverKey(Math.floor(sx / 128), Math.floor(sy / 128)), key);
        const cell = coverCell(sx, sy);
        assert.equal(((cell % 1024) >> 8) + 4 * (cell >> 18), bit);
        assert.ok(
          index[key] & (1 << bit) ||
            study.unavailable.includes(subtile(key, i, j)),
          key + " " + bit,
        );
        n++;
      }
    }
  }
  assert.ok(n > 300);
  const pixels = new Uint8ClampedArray([
    10, 125, 60, 0, 10, 125, 60, 255, 60, 109, 165, 255,
  ]);
  assert.deepEqual(Array.from(photoCover(pixels)), [255, 1, 0]);
});

test("裸地の淡い緑は粗い航空写真のみで林にせず、水域と詳細写真の優先順を維持する", () => {
  for (const coarse of [0, 1, 2]) {
    assert.equal(habitat(60, coarse, -1), 0);
    assert.equal(habitat(60, coarse, 2), 2);
    assert.equal(habitat(60, coarse, 1), 1);
    assert.equal(habitat(80, coarse, 2), 0);
    assert.equal(habitat(95, coarse, -1), 2);
  }
});
