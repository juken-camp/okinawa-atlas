import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { coverCell, coverCount } from "../drive/cover.ts";
import { plotSize } from "../drive/plots.ts";
import {
  PARK,
  CAMPUS,
  readSpaces,
  spaceCoverage,
} from "../drive/green-spaces.ts";
import {
  canopyStream,
  acceptCrown,
  crownStep,
  crownAnchor,
  crownHeight,
  crownDensity,
  plantHeight,
} from "../drive/canopy.ts";

const folder = "public/canopy/";
test("全域の樹冠推定ページの出典、格子、ハッシュと件数を照合", () => {
  const ids = JSON.parse(readFileSync("map-index.json"));
  const { tiles, sheets, quality } = JSON.parse(
    readFileSync(folder + "sources.json"),
  );
  assert.deepEqual(Object.keys(tiles).sort(), ids.slice().sort());
  assert.equal(Object.keys(sheets).length, 11);
  for (const v of [...Object.values(sheets), quality.clouds, quality.p95])
    assert.match(v, /^[0-9a-f]{64}$/);
  let count = 0;
  for (const id of ids) {
    const [expected, hash] = tiles[id],
      bytes = gunzipSync(readFileSync(folder + id + ".bin"));
    assert.equal(bytes.byteLength, coverCount);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), hash);
    count += expected;
  }
  assert.equal(count, 14670854);
  const page = gunzipSync(readFileSync(folder + "3500-1738.bin"));
  // 福州園の樹林と久米の公園内。園全体の一律の高さではない。
  const estimate = (x, z) => crownHeight(page[coverCell(x / 69, z / 69)]);
  assert.ok(estimate(-29479.6, 23835.1 + 43) >= 7);
  assert.ok(estimate(-29479.6 - 52, 23835.1 - 16) < 5);
  assert.equal(plantHeight(0, 0), 4.1);
  assert.equal(crownDensity(0x5c), 3);
  assert.equal(plantHeight(0x50, 1000), 6);
});
test("単木の目安は樹冠の濃い四分区画に固定し、負のタイルでも移動や再訪でずれない", () => {
  for (const i of [-47001, -1025, -1024, -1, 0, 1023, 1024, 16001]) {
    for (let q = 0; q < 4; q++) {
      const j = i + 2,
        code = 0x40 + q;
      const a = crownAnchor(i, j, code);
      assert.deepEqual(a, crownAnchor(i, j, code));
      assert.equal(Math.floor((a.x * 2) / crownStep), 2 * i + (q & 1));
      assert.equal(Math.floor((a.z * 2) / crownStep), 2 * j + (q >> 1));
      assert.equal(
        coverCell(a.x / 69, a.z / 69),
        (i & 1023) + 1024 * (j & 1023),
      );
    }
  }
});
test("二系統の根拠がある植生のみ補完。水面、運動場、駐車場、工事や農地を優先", () => {
  const h = 0x60;
  for (const s of [3, 4, 5]) assert.equal(acceptCrown(h, s, 1, 10, 2), false);
  for (const p of [3, 4, 7, 8, 9])
    assert.equal(acceptCrown(h, PARK, p, 10, 2), false);
  for (const l of [40, 80]) assert.equal(acceptCrown(h, PARK, 1, l, 2), false);
  assert.ok(!acceptCrown(0, PARK, 0, 50, 1));
  assert.ok(!acceptCrown(0x10, PARK, 0, 50, 1));
  assert.ok(!acceptCrown(h, 0, 0, 50, 0));
  assert.ok(!acceptCrown(h, 0, 0, 50, 255));
  assert.ok(!acceptCrown(h, CAMPUS, 0, 50, 255));
  assert.ok(acceptCrown(h, PARK, 0, 50, 0));
  assert.ok(acceptCrown(h, 0, 0, 10, 0));
  assert.ok(acceptCrown(h, 0, 0, 50, 1));
  assert.ok(acceptCrown(h, CAMPUS, 0, 50, 3));
});
function buffer() {
  return {
    plots: new Uint8Array(plotSize ** 2),
    pixels: new Uint16Array(plotSize ** 2),
  };
}
test("地図の公園境界を再利用し、元の地表分類・道路の入力値を維持", () => {
  const input = JSON.parse(
    gunzipSync(readFileSync("public/street/green-spaces.bin")),
  );
  const rows = readSpaces(input);
  assert.equal(rows.length, 2861);
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((k) => rows.filter((a) => a.kind === k).length),
    [1023, 372, 347, 920, 199],
  );
  const park = rows.find((r) => r.id === 552607211);
  assert.equal(park.kind, PARK);
  const x = -29479.617,
    z = 23835.135;
  const { plots, pixels } = buffer(),
    area = spaceCoverage();
  area.paint(rows, x, z, plots, pixels);
  assert.ok(area.greens >= 2);
  assert.equal(area.use(-56, -7), PARK);
  assert.equal(area.use(0, 0), 0);
  assert.ok(pixels.includes(0xff00));
  assert.ok(!plots.some(Boolean));
  area.paint(rows, 0, -999000, plots, pixels);
  assert.equal(area.greens, 0);
  assert.equal(area.use(-56, -7), 0);
  assert.throws(() => readSpaces([[1, 4, 1, 2, 3, 4]]));
});
test("園内にある競技場から外の駐車場まで、大きさに関わらず除外する", () => {
  const rectangle = (kind, x, y, w, h) => [kind, kind, x, y, w, 0, 0, h, -w, 0];
  const sites = readSpaces([
    rectangle(3, -50, -50, 100, 100),
    rectangle(4, 80, -500, 750, 600),
    rectangle(1, -300, -300, 600, 600),
  ]);
  const { plots, pixels } = buffer(),
    coverage = spaceCoverage();
  const id = 256 + 256 * 512;
  plots[id] = 9;
  pixels[id] = 0xff0;
  coverage.paint(sites, 0, 0, plots, pixels);
  assert.equal(coverage.use(0, 0), 3);
  assert.equal(coverage.use(14, 0), 4);
  assert.equal(coverage.use(-24, -26), 1);
  assert.equal(pixels[id], 0xff0);
  assert.equal(plots[id], 9);
});

test("近傍だけを読み込み、県内の負座標と区画境界で値を引き継ぐ", async () => {
  const keys = ["3503-1735", "3503-1736", "3504-1735", "3504-1736"];
  const loads = [],
    changed = [];
  const stream = canopyStream(
    new Set(keys),
    () => changed.push(stream.ready),
    async (name, signal) => {
      const value = keys.indexOf(name) + 1;
      const data = new Uint8Array(coverCount).fill(value);
      data[0] = 90 + value;
      loads.push({ name, signal });
      return data;
    },
  );
  stream.update(-1200, -1200);
  assert.equal(stream.at(-1, -1), 0);
  await Promise.resolve();
  assert.equal(stream.at(-1, -1), 1);
  stream.update(10, 10);
  await Promise.resolve();
  assert.equal(stream.ready, 4);
  assert.deepEqual(
    loads.map((r) => r.name),
    keys,
  );
  assert.deepEqual(changed, [1, 2, 3, 4]);
  assert.equal(stream.at(-0.01, 0.01), 2);
  assert.equal(stream.at(0.01, -0.01), 3);
  assert.equal(stream.at(0, 0), 94);
  assert.equal(stream.at(0.125, 0), 4);
  stream.update(281, 281);
  assert.equal(stream.ready, 1);
  assert.ok(loads.slice(0, 3).every((r) => r.signal.aborted));
  assert.equal(stream.at(-1, -1), 0);
  stream.dispose();
  assert.equal(stream.ready, 0);
  assert.ok(loads[3].signal.aborted);
});

test("飛び先で古い読み込みを破棄し、破損・切断・終了後に再描画しない", async () => {
  const requests = [];
  let count = 0;
  const stream = canopyStream(
    new Set(["3504-1736"]),
    () => count++,
    (name, signal) =>
      new Promise((resolve, reject) =>
        requests.push({ resolve, reject, signal }),
      ),
  );
  const back = () => {
    stream.update(30000, 45000);
    stream.update(1000, 1000);
  };
  back();
  back();
  assert.ok(requests[0].signal.aborted);
  requests[0].resolve(new Uint8Array(coverCount).fill(19));
  requests[1].resolve(new Uint8Array(300));
  await Promise.resolve();
  assert.equal(stream.at(1, 1), 0);
  back();
  requests[2].reject(new Error("offline"));
  await Promise.resolve();
  assert.equal(stream.ready, 0);
  back();
  stream.dispose();
  requests[3].resolve(new Uint8Array(coverCount).fill(11));
  await Promise.resolve();
  assert.equal(stream.ready, 0);
  assert.equal(count, 0);
});
