import { test } from "node:test";
import assert from "node:assert/strict";
import { courses } from "../../scripts/roads/courses.mjs";
import { dashReport } from "../../scripts/roads/dash-phase.mjs";

import {
  paintCode,
  paintStrokes,
  tracePaint,
  tilePhase,
  runSignature,
} from "../../drive/roads/paint-phase.ts";
import { network } from "../../drive/roads/network.ts";
import { carries } from "../../scripts/roads/paint-seams.mjs";
import { UNPAVED } from "../../drive/street-profile.ts";

for (const [id, key, min] of [
  ["chatan", "reverse", 18],
  ["route58", "role", 75],
  ["shuri", "joint", 24],
  ["boundary", "joint", 10],
]) {
  test(
    id + " 同じ車線の破線を経路の向きや線分の切れ目で動かさない",
    async (t) => {
      const r = await dashReport(courses.find((c) => c.id === id));
      t.diagnostic(JSON.stringify(r[key]));
      assert.ok(r[key].n >= min);
      assert.equal(r[key].over, 0);
    },
  );
}

const segment = (a, b, bits = 64) => [6, a, 1, b, 1, bits];
const residual = (x) => Math.abs(x - 8 * Math.round(x / 8));

test("同じ車線が逆向きに記録された場合も位相は連続し、同じ行の重複は数えない", () => {
  const rows = [
    segment(1, 1.5),
    segment(1.75, 1.5),
    segment(1.5, 1.75),
    segment(1.75, 2),
  ];
  assert.deepEqual(paintStrokes(rows), [[1, -2, 4]]);
  tracePaint(rows, "test");
  assert.equal(
    residual(tilePhase(rows[0]) + 34.5 + tilePhase(rows[1]) + 17.25),
    0,
  );
  assert.equal(residual(tilePhase(rows[1]) + tilePhase(rows[3])), 0);
  const graph = network(rows);
  assert.equal(graph.links.size, 3);
  const e = graph.links.get(rows[1]);
  for (const m of [0, 2.44, 77433.42])
    for (const direction of [-8, 0, 3, 8])
      for (const forward of [true, false]) {
        const code = Math.fround(
          paintCode({ link: e, x: 1.625, z: 1, m, forward }, direction),
        );
        const shift = Math.floor((code + 16) / 32);
        assert.equal(code - 32 * shift, direction);
        const at = tilePhase(rows[1]) + 0.125 * 69;
        assert.ok(residual(m + shift / 1024 - (forward ? at : -at)) < 0.0005);
      }
});

test("分岐、急な角、車線数の切替、未舗装、点情報をまたいで距離を継がない", () => {
  const a = segment(1, 2),
    b = segment(2, 3),
    c = [6, 2, 1, 2, 2, 64];
  assert.equal(paintStrokes([a, b, c]).length, 3);
  assert.equal(paintStrokes([a, c]).length, 2);
  assert.equal(paintStrokes([a, segment(2, 3, 96)]).length, 2);
  assert.equal(
    paintStrokes([segment(1, 2, 64 | UNPAVED), [-1, 2, 1, 2, 1, 64], b]).length,
    1,
  );
  assert.equal(paintStrokes([segment(1, 1), segment(3, 4, 0)]).length, 0);
});

test("区画の繋ぎを複数回跨ぐ道路で同一の4 m破線をどちらからでも復元", () => {
  const rows = new Map([
    ["a", [segment(125, 128)]],
    ["b", [segment(128, 256)]],
    ["c", [segment(256, 259)]],
  ]);
  // Change the length away from an exact multiple of 8 m.
  rows.get("a")[0][3] = 127.75;
  rows.get("b")[0][1] = 127.75;
  const seeds = carries(rows);
  const shifts = [];
  for (const [name, list] of rows) {
    const run = paintStrokes(list)[0],
      seed = seeds[name]?.[0];
    const len = (list[0][3] - list[0][1]) * 69;
    let s = 0;
    if (seed) {
      assert.equal(seed[0], run[0]);
      assert.equal(seed[1], runSignature(list, run));
      const changed = list.map((q) => q.slice());
      changed[0][4] += 0.125;
      assert.notEqual(seed[1], runSignature(changed, run));
      s = seed[2] / 1024;
    }
    shifts.push(run[0] > 0 ? s : -s - len);
  }
  assert.ok(Object.keys(seeds).length > 0);
  assert.ok(residual(shifts[0] + 2.75 * 69 - shifts[1]) < 0.001);
  assert.ok(residual(shifts[1] + 128.25 * 69 - shifts[2]) < 0.001);
});

test("古宇利の連続区間で緯度による長さの差を標本ごとにリセットしない", async () => {
  const r = await dashReport(courses.find((c) => c.id === "kouri"));
  assert.ok(r.interval.n >= 50);
  assert.ok(r.interval.quantiles[1] < 0.01);
  assert.ok(r.shift.quantiles[1] < 0.01);
});
