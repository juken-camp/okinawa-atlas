import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as T from "three";
import { settlement } from "../drive/distant-houses.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  readLandscape,
  landscapeCell,
  reliefMesh,
  dropMetres,
} from "../drive/distant-terrain.ts";

function atlas(area) {
  const file = readFileSync("public/street/landscape-" + area + ".bin");
  assert.ok(file.length <= 460000);
  const bytes = gunzipSync(file);
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  );
}
test("4地域で地理院の標高区画とWorldCoverの位置を一致させ、欠測と標高0を区別", () => {
  const counts = [296636, 13117, 43501, 88934];
  const peaks = [493, 313, 110.5, 518.5];
  const tileCounts = [61, 5, 12, 25];
  const points = [
    [362, -466, 477.5],
    [-1732, 83, 113.5],
    [-3916, 2634, 19.5],
    [-5514, 3230, 490.5],
  ];
  for (let k = 0; k < 4; k++) {
    const raw = atlas(k);
    const tiles = readLandscape(raw, k);
    assert.throws(() => readLandscape(raw, (k + 1) % 4));
    assert.throws(() => readLandscape(raw.slice(0, -2), k));
    assert.equal(tiles.size, tileCounts[k]);
    let measured = 0,
      zero = 0,
      peak = 0,
      forest = 0,
      water = 0,
      city = 0;
    for (const [id, cell] of tiles) {
      const originX = (Math.floor(id / 4096) - 3504) * 128;
      const originZ = ((id % 4096) - 1736) * 128;
      for (let i = 0; i < cell.length; i++) {
        const v = cell[i],
          h = v & 2047;
        if (i % 137 === 0 || i === cell.length - 1)
          assert.equal(
            landscapeCell(tiles, originX + (i % 128), originZ + (i >> 7)),
            v,
          );
        if (v & 2048) water++;
        if (v & 12288) forest++;
        if (v & 49152) city++;
        if (h === 2047) continue;
        measured++;
        if (!h) zero++;
        peak = Math.max(peak, h * 0.5);
      }
    }
    assert.ok(forest > 100 && water > 100 && city > 100);
    assert.ok(zero > 0 && measured < tiles.size * 16384);
    assert.equal(measured, counts[k]);
    assert.equal(peak, peaks[k]);
    const [x, z, h] = points[k];
    assert.equal((landscapeCell(tiles, x, z) & 2047) / 2, h);
    assert.equal(landscapeCell(tiles, 1e6, -1e6), undefined);
  }
});

test("遠景の地形は負座標でも段階間がつながり、向きだけで地形や明るさは飛ばない", () => {
  const m = reliefMesh(),
    g = m.geometry,
    p = g.attributes.position;
  const base = (x, z) => (Math.sin(x * 0.42) * Math.cos(z * 0.275) + 2) * 0.44;
  const data = readLandscape(atlas(0), 0);
  for (const [x, z] of [
    [0, 0],
    [-365.5, 349],
    [346.5, -445],
    [-50.38, -271.7],
  ]) {
    m.rebuild(x, z, base, data);
    const version = p.version;
    m.rebuild(x, z, base, data);
    assert.equal(version, p.version);
    assert.ok(m.measured > 0);
    assert.ok(g.drawRange.count > 0 && g.drawRange.count / 3 <= 14800);
    const edges = new Map();
    let area = 0;
    for (let i = 0; i < g.drawRange.count; i += 3) {
      const a = g.index.getX(i),
        b = g.index.getX(i + 1),
        c = g.index.getX(i + 2);
      const area2 =
        (p.getX(c) - p.getX(a)) * (p.getZ(b) - p.getZ(a)) -
        (p.getZ(c) - p.getZ(a)) * (p.getX(b) - p.getX(a));
      assert.ok(area2 > 0);
      area += area2 * 0.5;
      for (const [u, v] of [
        [a, b],
        [b, c],
        [c, a],
      ]) {
        assert.ok(Number.isFinite(p.getY(u)));
        const key = Math.min(u, v) * p.count + Math.max(u, v);
        edges.set(key, 1 + (edges.get(key) || 0));
      }
    }
    assert.equal(area, 960 ** 2);
    const cx = 16 * Math.round(x / 16) + 0.5,
      cz = 16 * Math.round(z / 16) + 0.5;
    for (const [key, n] of edges) {
      if (n === 2) continue;
      const u = Math.floor(key / p.count),
        v = key % p.count;
      assert.equal(n, 1);
      assert.ok(
        (p.getX(u) === p.getX(v) && Math.abs(p.getX(u) - cx) === 480) ||
          (p.getZ(u) === p.getZ(v) && Math.abs(p.getZ(u) - cz) === 480),
        "内部辺は両側に面を持つ",
      );
    }
  }
  assert.ok(Math.abs(dropMetres(30_000) - 70.63) < 0.1);
  const previous = p.version;
  m.rebuild(-50.38, -271.7, base);
  assert.equal(m.measured, 0);
  assert.equal(p.version, previous + 1);
});

test("既存の建物セルだけで遠くの街を補い、近景の重複や画角外の送信を避ける", () => {
  const tile = (u, v, h = 7) => [h, u, v, u + 18, v, u + 18, v + 20, u, v + 20];
  const calls = [];
  const grid = {
    revision: 1,
    rows: (x, z) => {
      calls.push([x, z]);
      if (x === 0 && z === 2) return [tile(10, 1120), tile(110, 1150, 1)];
      if (x === 0 && z === -2) return [tile(15, 128 * 122)];
      if (x === 2 && z === 0) return [tile(1110, 0, 10)];
    },
  };
  const h = (x, z) => Math.sin(z) * 0.013;
  const { geometry: g, count, select } = settlement(0, 0, grid, h, 8);
  assert.equal(count, 3);
  assert.ok(calls.every(([x, z]) => Math.abs(x) > 1 || Math.abs(z) > 1));
  assert.equal(g.index.count, 3 * 30);
  const source = g.index;
  const cam = new T.PerspectiveCamera(66, 390 / 850, 0.002, 12);
  const rotate = (x, z) => {
    cam.lookAt(x, 0, z);
    cam.updateMatrixWorld();
    select(cam);
    assert.strictEqual(g.index, source);
    assert.equal(g.drawRange.count, 30);
    const p = new T.Vector3().fromBufferAttribute(
      g.getAttribute("position"),
      source.getX(0),
    );
    assert.ok(p.x * x + p.z * z > 3);
    const v = g.index.version;
    select(cam);
    assert.equal(g.index.version, v);
  };
  rotate(0, -1);
  rotate(1, 0);
  rotate(0, 1);
  rotate(0, -1);
  cam.lookAt(-1, 0, 0);
  cam.updateMatrixWorld();
  select(cam);
  assert.equal(g.drawRange.count, 0);
  const result = settlement(0, 0, grid, h, 1);
  assert.equal(result.count, 1);
  const bare = settlement(0, 0, { revision: 0, rows: () => undefined }, h, 380);
  assert.equal(bare.count, 0);
  bare.select(cam);
  assert.equal(bare.geometry.drawRange.count, 0);
});
test("遠景の可視判定は近景用の遠クリップを越えても残し、振り返って復元できる", () => {
  const m = reliefMesh(),
    g = m.geometry;
  m.rebuild(-365.5, 349, () => 0, readLandscape(atlas(0), 0));
  const cam = new T.PerspectiveCamera(68, 0.46, 0.002, 12);
  cam.position.set(-365.5, 1, 349);
  const pos = g.getAttribute("position"),
    full = g.drawRange.count;
  const turn = (dir) => {
    cam.lookAt(-365.5, 1, 349 + dir);
    cam.updateMatrixWorld();
    m.select(cam);
    assert.ok(g.drawRange.count < full * 0.75);
    const arr = g.index.array.slice(0, g.drawRange.count);
    assert.ok(arr.some((i) => (pos.getZ(i) - 349) * dir > 200));
    return arr;
  };
  const a = turn(1);
  turn(-1);
  assert.deepEqual(turn(1), a);
});
