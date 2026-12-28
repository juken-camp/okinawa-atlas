import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Group } from "three";
import { footfall, footTraffic, passOffset } from "../drive/street-life.ts";
import { sliceOffsets } from "../drive/ground-atlas.ts";
import { readMeadow, Meadow } from "../drive/meadow.ts";
import { windClock, nextGust } from "../drive/breeze.ts";

const packed = readFileSync("public/street/meadow.bin");
const buf = Uint8Array.from(gunzipSync(packed)).buffer;
test("草葉4種の実形状を検査し、頂点と索引の欠落・破損を区別する", () => {
  assert.ok(packed.byteLength < 14000);
  const plants = readMeadow(buf);
  assert.deepEqual(
    plants.map((p) => p.triangles.length / 3),
    [290, 310, 340, 79],
  );
  for (const p of plants) {
    assert.ok(p.colour.every((c) => c >= 0 && c <= 1.4));
    assert.ok(p.colour.some((c) => c > 0.1));
    assert.equal(p.vertex.length, p.colour.length);
    const y = p.vertex.filter((_, i) => i % 3 === 1);
    assert.equal(Math.max(...y), 1);
    assert.ok(Math.abs(Math.min(...y)) < 0.2);
  }
  const bad = buf.slice(0);
  const v = new DataView(bad);
  v.setUint16(8 + v.getUint16(4, true) * 8, 65535, true);
  assert.throws(() => readMeadow(bad));
  assert.throws(() => readMeadow(buf.slice(0, -2)));
  assert.throws(() => readMeadow(new ArrayBuffer(64)));
});
test("近景の描画上限・影の風向・形状を取得できない場合の代替を検査", () => {
  const group = new Group();
  const empty = new Meadow([], 1200);
  empty.add(1, 1, 0, 1, 55, true);
  empty.mesh(group);
  assert.equal(group.children.length, 0);
  for (const budget of [2080, 3980]) {
    group.clear();
    const clumps = new Meadow(readMeadow(buf), budget);
    for (let i = 0; i < 80; i++) clumps.add(i, 2, 5, 1.42, 41 * i, i % 5 === 0);
    clumps.mesh(group);
    assert.equal(group.children.length, 1);
    const mesh = group.children[0],
      g = mesh.geometry;
    assert.ok(g.index.count / 3 <= budget && g.index.count / 3 > budget - 79);
    assert.equal(g.attributes.flexibility.count, g.attributes.position.count);
    g.computeBoundingBox();
    assert.ok(g.boundingBox.min.y > 4.8 && g.boundingBox.max.y < 6.13);
    const sources = [];
    for (const m of [mesh.material, mesh.customDepthMaterial]) {
      const s = {
        uniforms: {},
        vertexShader: "#include <begin_vertex>",
        fragmentShader: "",
      };
      m.onBeforeCompile(s, {});
      assert.equal(s.uniforms.fieldClock, windClock);
      sources.push(s.vertexShader);
    }
    assert.equal(sources[0], sources[1]);
    const initial = windClock.value;
    nextGust(0.08, false);
    assert.equal(windClock.value, initial + 0.08);
    let disposed = false;
    mesh.customDepthMaterial.addEventListener("dispose", () => {
      disposed = true;
    });
    mesh.material.dispose();
    g.dispose();
    assert.ok(disposed);
  }
});
test("沿岸の風と植生は１枚の可逆圧縮テクスチャを兼用", () => {
  const image = readFileSync("public/street/island-field.webp");
  assert.ok(image.byteLength < 125000);
  assert.equal(image.toString("ascii", 8, 16), "WEBPVP8L");
  const wh = image.readUInt32LE(21);
  assert.deepEqual([1 + (wh & 16383), 1 + ((wh >>> 14) & 16383)], [256, 256]);
});

test("地表の４つの材質は上下を反転し、個別の縮小画像を参照する", () => {
  for (const n of [384, 512]) {
    assert.deepEqual(sliceOffsets(n), [
      [0, n],
      [n, n],
      [0, 0],
      [n, 0],
    ]);
  }
  for (const n of [0, NaN, 10.5, 1025]) assert.throws(() => sliceOffsets(n));
});

test("建物の少ない畑・住宅地・商店街の通行量は連続的に変わり、カメラ付近で急増しない", () => {
  const path = { x: 0, z: 0, dx: 0, dz: 1, w: 6 };
  const crops = (x, z) => {
    assert.ok(Math.abs(x) >= 15 && Math.abs(z) <= 12);
    return 40;
  };
  const farm = footfall(path, crops, 2, 0),
    barn = footfall(path, crops, 3, 0);
  const suburb = footfall(path, () => 50, 9, 0),
    downtown = footfall(path, () => 50, 22, 14);
  assert.ok(
    farm > 0.01 &&
      farm <= barn &&
      barn < 0.2 &&
      barn - farm < 0.025 &&
      suburb > 0.56 &&
      suburb < downtown &&
      downtown <= 1,
  );
  function count(area) {
    const accept = footTraffic();
    return Array.from({ length: 140 }, (_, i) =>
      accept(i, 712, 20, 22, () => area),
    ).filter(Boolean).length;
  }
  assert.ok(
    count(farm) > 0 &&
      count(farm) * 4 < count(suburb) &&
      count(suburb) < count(downtown),
  );
  const enter = footTraffic();
  assert.equal(
    enter(14, 1, 1, 14, () => 0),
    false,
  );
  assert.equal(
    enter(14, 1, 1, 15, () => 1),
    false,
  );
  assert.equal(
    enter(14, 1, 100, 110, () => 1),
    true,
  );
  assert.equal(
    enter(14, 2, 100, 110, () => 0),
    false,
  );
});

test("歩行者は前後から距離を取る。道の中央や反対側には移らない", () => {
  for (const width of [4.6, 5, 6, 8.5]) {
    for (const a of [0.54, 1.25]) {
      const target = width * 0.5 + a;
      const far = passOffset(width, 7, target, target);
      assert.equal(far, target);
      const near = passOffset(width, 0, target, target);
      assert.ok(
        near >= width * 0.5 + 0.35 &&
          near <= width * 0.5 + 1.5 &&
          Math.abs(near - target) > 0.8,
      );
      let prev = far;
      for (let t = 6.5; t > 0; t -= 0.05) {
        const pos = passOffset(width, t, target, target);
        assert.ok(Math.abs(pos - prev) < 0.02);
        prev = pos;
      }
    }
  }
});
