import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { treeLookup } from "../drive/window-grove.ts";
import * as T from "three";

// Mirror the shader's nearest-cell lookup, including the GL texture's
// float precision, snap-to-grid origin, height, family and orientation.
function lookup(g, x, z) {
  const { width, height, data } = g.field.image;
  const i = Math.floor((x - g.center.x + 64) / 2),
    j = Math.floor((z - g.center.y + 64) / 2);
  if (i < 0 || i >= width || j < 0 || j >= height) return null;
  const k = 4 * (i + width * j),
    tag = data[k + 3];
  if (!tag) return null;
  const packed = Math.floor(tag / 256);
  return {
    x: data[k] + g.center.x,
    z: data[k + 2] + g.center.y,
    y: data[k + 1],
    h: Math.floor(packed / 3) / 64,
    species: packed % 3,
    yaw: (tag / 256 - packed) * Math.PI * 2,
  };
}

test("窓の植栽の索引は同一地点を指し続け、角度の境界で樹種・高さを混同しない", () => {
  const g = treeLookup();
  assert.equal(g.field.type, T.FloatType);
  assert.equal(g.field.magFilter, T.NearestFilter);
  assert.equal(g.field.flipY, false);
  assert.equal(g.field.image.data.byteLength, 65536);
  const x = 31124.5625,
    z = -58371.21875,
    y = 27.5;
  for (const species of [0, 1, 2]) {
    for (const yaw of [
      0,
      Math.PI / 2,
      -0.01,
      Math.PI * 2 - 1e-7,
      12.48,
      -99.6,
    ]) {
      for (const dx of [-22, 0, 15, 31]) {
        g.reset(x + dx, z + dx * 0.2);
        assert.equal(lookup(g, x, z), null);
        g.place(species, x, y, z, 7.67467, yaw);
        assert.equal(g.count, 1);
        const p = lookup(g, x + 0.01, z - 1);
        assert.equal(p.species, species);
        assert.ok(Math.abs(p.h - 7.67467) < 0.008);
        assert.ok(Math.cos(p.yaw - yaw) > 0.9999);
        assert.deepEqual([p.x, p.y, p.z], [x, y, z]);
      }
    }
  }
});

test("隣の木から近いセルだけ更新し、再配置や無効なデータで前の木を残さない", () => {
  const g = treeLookup();
  for (const order of [
    [1, 2],
    [2, 1],
  ]) {
    g.reset(0, 0);
    g.place(2, 2000, 3, 0, 4.9, 0);
    g.place(0, 1, 1, 1, -3, 1);
    g.place(1, 0, 0, 0, 5, NaN);
    assert.equal(g.count, 0);
    for (const i of order) g.place(i, i === 1 ? -2 : 2, 0, 0, 5, 0);
    assert.equal(lookup(g, -0.1, 0).species, 1);
    assert.equal(lookup(g, 0.1, 0).species, 2);
    assert.equal(lookup(g, 30, 0), null);
    assert.equal(lookup(g, 0, 80), null);
  }
  g.reset(80, 0);
  assert.ok(g.field.image.data.every((x) => x === 0));
});
test("反射用の４方向×３樹種をアルファ付きWebP１枚で配信する", () => {
  const file = readFileSync("public/street/reflection-grove.webp");
  assert.equal(file.toString("ascii", 8, 16), "WEBPVP8X");
  assert.ok(file[20] & 16);
  assert.equal(1 + file.readUIntLE(24, 3), 4 * 96);
  assert.equal(1 + file.readUIntLE(27, 3), 3 * 96);
  assert.ok(file.length < 54000);
});
