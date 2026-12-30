import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  size,
  step,
  below,
  roofSamples,
  skyExposure,
  rollingSky,
} from "../drive/sky-exposure.ts";
import { roofReference as sample } from "../scripts/sky-reference.mjs";
const house = (x, z, w, h, y) => ({
  ring: [
    { x, y: z },
    { x: x + w, y: z },
    { x: x + w, y: z + h },
    { x, y: z + h },
  ],
  y,
});

test("斜めの路地や手前の低層住宅に隠れる空を256方向の全交差計算に照らす", () => {
  const sites = [
    house(3, -18, 6, 30, 6),
    house(12, 3, 30, 24, 23),
    house(21, -15, 18, 9, 15),
    house(-15, 12, 9, 12, 13),
    house(-36, -15, 15, 15, 18),
  ];
  const data = roofSamples(0, 0, 0, sites),
    bytes = skyExposure(data);
  let sum = 0,
    n = 0,
    max = 0;
  for (let z = 29; z <= 35; z++)
    for (let x = 28; x <= 32; x++)
      for (const y of [0, 4, 8, 16]) {
        const expected = sample(data, x, z, y);
        const b = 4 * (x + z * size + (size * size * (y + below)) / step);
        expected.forEach((v, q) => {
          const e = Math.abs(bytes[b + q] - v);
          sum += e;
          max = Math.max(max, e);
          n++;
        });
      }
  assert.ok(sum / n < 7, String(sum / n));
  assert.ok(max < 39, String(max));
});
test("平行移動と建物の編集後も、前フレームの再利用結果と全面再計算をバイト単位で一致させる", () => {
  const sample = rollingSky();
  const cases = [
    [0, 0, 0, 14],
    [3, 0, 0, 14],
    [6, 0, -3, 14],
    [6, 0, -3, 15],
    [6, 0, -3, 0],
    [6, 4, -3, 0],
    [6, -4, -3, 50],
    [-30, -4, 15, 50],
    [0, -4, 5, 8],
    [-203, -4, 12, 8],
    [333, 0, -300, 8],
    [0, 0, 0, 80],
  ];
  let changes = 0,
    last;
  for (const [x, y, z, h] of cases) {
    const lots = [
      house(-36 - x, -24 - z, 6, 21, 12),
      house(120 - x, -34 - z, 12, 20, h),
      house(9 - x, -9 - z, 15, 27, h),
    ];
    const data = roofSamples(x, y, z, lots),
      expected = skyExposure(data);
    const actual = sample(data);
    assert.deepEqual(actual, expected);
    if (last && Buffer.compare(last, actual) !== 0) changes++;
    last = expected;
    structuredClone(actual, { transfer: [actual.buffer] });
    assert.equal(actual.byteLength, 0);
    assert.deepEqual(sample(data), expected);
  }
  assert.ok(changes >= 8);
  assert.ok(!sample(roofSamples(0, 0, 0, [])).some(Boolean));
});
