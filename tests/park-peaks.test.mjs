import { evidence } from "../scripts/park-evidence.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { readFileSync, readdirSync } from "node:fs";
import {
  decodePeaks,
  localPeaks,
  eligiblePeak,
  patchStream,
} from "../drive/park-peaks.ts";
import { crownHeight } from "../drive/canopy.ts";
import { coverKey } from "../drive/cover.ts";
import { PARK, CAMPUS } from "../drive/green-spaces.ts";
import counts from "../drive/park-crowns.json" with { type: "json" };
import source from "../public/park-canopy/sources.json" with { type: "json" };
const folder = "public/park-canopy/";
function read(key) {
  return gunzipSync(readFileSync(folder + key + ".bin"));
}

test("公園・学校付近を含む写真と樹高62枚は原版別の照合値・座標・件数・順序に一致する", () => {
  const keys = Object.keys(source).sort();
  assert.equal(keys.length, 62);
  assert.deepEqual(Object.keys(counts).sort(), keys);
  assert.deepEqual(
    readdirSync(folder)
      .filter((x) => x.endsWith(".bin"))
      .sort(),
    keys.map((x) => x + ".bin"),
  );
  let total = 0;
  for (const key of keys) {
    const content = readFileSync(folder + key + ".bin");
    const bytes = gunzipSync(content);
    const [n, length, expected] = source[key];
    assert.equal(content.length, length);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), expected);
    assert.equal(n, counts[key]);
    const page = decodePeaks(key, bytes, n);
    const items = [];
    localPeaks(page, page.east + 4416, page.south + 4416, 6300, items);
    assert.equal(items.length, n);
    assert.ok(
      items.every(
        (p) =>
          Math.abs(p.x) < 4416 &&
          Math.abs(p.z) < 4416 &&
          crownHeight(p.code) >= 3 &&
          p.photo >= 1 &&
          p.photo <= 4 &&
          p.adjacent >= (p.photo === 4 ? 5 : 1) &&
          p.adjacent <= 8,
      ),
    );
    assert.equal(
      coverKey(Math.floor(page.east / 8832), Math.floor(page.south / 8832)),
      key,
    );
    total += n;
  }
  assert.equal(total, 34306);
});

test("行を飛ばしても負の座標・境界上で全件探索と同じ樹頂候補になる", () => {
  for (const key of ["3501-1738", "3500-1738", Object.keys(counts)[0]]) {
    const page = decodePeaks(key, read(key), counts[key]);
    const all = [];
    localPeaks(page, page.east, page.south, 13000, all);
    for (let j = 0; j < all.length; j += Math.ceil(all.length / 12)) {
      const a = all[j];
      const u = a.x - 124,
        v = a.z;
      const list = [];
      localPeaks(page, page.east + u, page.south + v, 124, list);
      const brute = all
        .map((p) => ({ ...p, x: p.x - u, z: p.z - v }))
        .filter((p) => p.x ** 2 + p.z ** 2 <= 124 ** 2);
      assert.deepEqual(list, brute);
      assert.ok(list.some((p) => p.x === 124 && p.z === 0));
    }
  }
});

test("異なる区画・長さ・版・重複セル・不正な高さのページを使用しない", () => {
  const key = "3500-1738",
    bytes = read(key),
    count = counts[key];
  assert.throws(() => decodePeaks("3501-1738", bytes, count));
  assert.throws(() => decodePeaks(key, bytes.subarray(0, 11), count));
  assert.throws(() => decodePeaks(key, bytes, count + 1));
  for (const value of [0, 1, 9, 16, 41, 68, 81, 255]) {
    const broken = Buffer.from(bytes);
    broken[broken.length - 1] = value;
    assert.throws(() => decodePeaks(key, broken, count));
  }
  for (const index of [0, 8, 12, 16]) {
    const b = Buffer.from(bytes);
    b.writeUInt32LE(index === 16 ? bytes.readUInt32LE(12) : 0, index);
    assert.throws(() => decodePeaks(key, b, count));
  }
  const offset = Buffer.concat([Buffer.from([0]), bytes]).subarray(1);
  assert.deepEqual(
    decodePeaks(key, offset, count),
    decodePeaks(key, bytes, count),
  );
});

test("学校には写真の緑も必須。駐車場・競技場・農地・水面や緑のない敷地には置かない", () => {
  const tall = 0x4c,
    low = 0x20;
  assert.ok(eligiblePeak(low, PARK, 0, 50, 3, 2));
  assert.ok(eligiblePeak(tall, CAMPUS, 0, 50, 2, 2));
  for (const use of [0, 3, 4, 5, 6])
    assert.equal(eligiblePeak(tall, use, 0, 50, 1, 8), false);
  for (const use of [CAMPUS, PARK]) {
    for (const plot of [3, 4, 7, 8, 9])
      assert.equal(eligiblePeak(tall, use, plot, 50, 2, 8), false);
    for (const land of [40, 80])
      assert.equal(eligiblePeak(tall, use, 0, land, 2, 8), false);
    assert.equal(eligiblePeak(tall, use, 0, 50, 0, 0), false);
  }
  assert.equal(eligiblePeak(tall, CAMPUS, 0, 10, 255, 8), false);
  assert.equal(eligiblePeak(tall, CAMPUS, 0, 10, 2, 1), false);
  assert.equal(eligiblePeak(low, PARK, 0, 50, 255, 0), false);
  assert.equal(eligiblePeak(tall, PARK, 0, 50, 255, 0), false);
});

test("緑地が見えるときだけ細密ページを開き、離島への移動・破損・終了後に反映しない", async () => {
  const requests = [];
  let paints = 0;
  const stream = patchStream(
    counts,
    () => paints++,
    (key, signal) =>
      new Promise((resolve) => requests.push({ key, signal, resolve })),
  );
  const update = (active) => stream.update(-29493, 23821, active);
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  update(false);
  assert.equal(requests.length, 0);
  update(true);
  update(true);
  assert.equal(requests.length, 1);
  const first = requests[0];
  assert.equal(first.key, "3500-1738");
  stream.update(-200000, 200000, true);
  assert.ok(first.signal.aborted);
  first.resolve(read(first.key));
  await flush();
  assert.equal(paints, 0);
  update(true);
  requests.at(-1).resolve(new Uint8Array(14));
  await flush();
  assert.equal(stream.ready, 0);
  update(false);
  update(true);
  requests.at(-1).resolve(read(first.key));
  await flush();
  assert.equal(stream.ready, 1);
  assert.ok(stream.nearby(-29493, 23821, 124).length > 0);
  update(false);
  assert.equal(stream.ready, 0);
  assert.deepEqual(stream.nearby(-29493, 23821, 124), []);
  update(true);
  stream.dispose();
  requests.at(-1).resolve(read(first.key));
  await flush();
  assert.equal(paints, 1);
});

test("写真の欠測、芝一色、プールや灰色の屋根だけでは樹冠にしない", () => {
  const patch = (f) =>
    Uint8Array.from(Array.from({ length: 49 }, (_, i) => f(i)).flat());
  const cases = [
    () => [0, 0, 0, 0],
    () => [80, 138, 70, 255],
    (i) => [21 + i, 145 + i, 192 + i, 255],
    (i) => [80 + 2 * i, 79 + 2 * i, 89 + 2 * i, 255],
    (i) => (i === 24 ? [40, 75, 32, 255] : [180, 170, 156, 255]),
  ];
  for (const pattern of cases) assert.equal(evidence(patch(pattern)), 0);
  const clear = patch((i) => [75 + i, 112 + i, 61 + i, 255]);
  assert.equal(evidence(clear), 24);
  clear[99] = 0;
  assert.equal(evidence(clear), 0);
  const shade = patch((i) => [87 + i, 102 + i, 108 + i, 255]);
  assert.equal(evidence(shade) >>> 4, 4);
  const pale = (x) => [104 + x, 109 + x, 105 + x, 255];
  assert.equal(evidence(patch(pale)), 72);
  // Trim a dark and a bright outlier before testing the local variation.
  assert.equal(
    evidence(patch((i) => pale(i === 23 ? -35 : i === 25 ? 35 : 0))),
    0,
  );
  assert.equal(
    evidence(patch((i) => (i % 2 ? [189, 188, 193, 255] : pale(i)))),
    0,
  );
  assert.equal(eligiblePeak(0x4c, PARK, 0, 50, 4, 8), true);
  assert.equal(eligiblePeak(0x4c, CAMPUS, 0, 50, 4, 8), false);
  assert.equal(eligiblePeak(0x20, PARK, 0, 50, 4, 8), false);
});
