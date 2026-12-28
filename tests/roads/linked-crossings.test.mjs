import { test } from "node:test";
import assert from "node:assert/strict";
import { segment, runModel } from "../../scripts/roads/model.mjs";
import { BRIDGE, ONE_WAY } from "../../drive/street-profile.ts";
const bits = ONE_WAY | 96;
const main = [segment(8, -45, 0, 0, 0, bits), segment(8, 0, 0, 45, 0, bits)];
const lanes = (flags = bits) => [
  segment(8, 45, 13, 3, 13, flags),
  segment(8, 3, 13, -45, 13, flags),
];
const controls = [segment(-1, 0, 0), segment(-1, 3, 13)];
const together = [
  [4, 3, 6, 24],
  [5, 3, -6, -24],
];
const axis = (a, i) => [a.getX(i), a.getY(i), a.getZ(i), a.getW(i)];
test("一本の横断線が中央を抜けるときだけ二つの車道の白帯を同じ原点・同じ角度で接続", async () => {
  await runModel({
    rows: [...main, ...lanes(), ...controls],
    details: [[], together, [], []],
    inspect: ({ g, scene }) => {
      const paint = axis(g.attributes.crossPaint, 60),
        [x, z, u, v] = paint;
      assert.ok(
        Math.abs(x - 64 - 3 / 128) < 1e-6 && Math.abs(z - 64 - 12 / 128) < 1e-6,
      );
      assert.ok(Math.abs(v / u + 0.25) < 1e-5);
      assert.ok(Math.hypot(u, v) > 11);
      const surface = scene.children.find(
        (o) => o.geometry?.attributes.carriage,
      ).geometry;
      assert.equal(surface.userData.crossingSpans, 1);
      let matched = 0;
      const a = surface.attributes.crossPaint;
      for (let i = 0; i < a.count; i++) {
        const row = axis(a, i);
        if (!row[2]) continue;
        assert.deepEqual(row, paint);
        matched++;
      }
      assert.ok(matched >= 12);
    },
  });
});
test("片側だけ・無標示・別層・逆参照ずれ・左側の並走路では中央を延長しない", async () => {
  for (const [ways, points, first = main] of [
    [
      lanes(),
      [
        [4, 3, 6, 24],
        [5, 3],
      ],
    ],
    [
      lanes(),
      [
        [4, 3],
        [5, 1],
      ],
    ],
    [lanes(bits | BRIDGE), together],
    [
      lanes(),
      [
        [4, 3, 6, 24],
        [5, 3, -7, -24],
      ],
    ],
    [lanes().map(([k, x, z, X, Z, f]) => [k, X, Z, x, z, f]), together],
    [lanes(), together, main.map(([k, x, z, X, Z, f]) => [k, X, Z, x, z, f])],
    [
      lanes().map(([k, x, z, X, Z, f]) => [k, X, Z, x, z, f]),
      together,
      main.map(([k, x, z, X, Z, f]) => [k, X, Z, x, z, f]),
    ],
  ])
    await runModel({
      rows: [...first, ...ways, ...controls],
      details: [[], points, [], []],
      inspect: ({ g, scene }) => {
        const a = g.attributes.crossPaint;
        assert.ok(Math.hypot(a.getZ(60), a.getW(60)) < 5.1);
        assert.equal(
          scene.children.find((o) => o.geometry?.attributes.carriage).geometry
            .userData.crossingSpans ?? 0,
          0,
        );
      },
    });
});
test("単独の斜めの横断を歩道の方向へ合わせ、ほぼ平行な記録を退ける", async () => {
  for (const deg of [76, 108, 12])
    await runModel({
      rows: [...main, ...controls.slice(0, 1)],
      details: [[], [[2, 3, deg]], [], []],
      inspect: ({ g }) => {
        const [, , u, v] = axis(g.attributes.crossPaint, 60);
        const radians = ((deg === 12 ? 0 : deg - 90) * Math.PI) / 180;
        assert.ok(u > 4.6 && Math.abs(v / u - Math.tan(radians)) < 0.001);
      },
    });
});

test("横断部を含む分離帯の平面を舗装して終端の空白を埋め、歩道で横断を分断しない", async () => {
  await runModel({
    rows: [...main, ...lanes(), ...controls],
    details: [[], together, [], []],
    inspect: ({ g, scene }) => {
      const surface = scene.children.find(
        (o) => o.geometry?.attributes.carriage,
      ).geometry;
      assert.ok(surface.userData.centrePaving > 40);
      assert.equal(g.attributes.paving.getX(60), 0);
      assert.ok(g.userData.dividers.every(([i]) => Math.abs(i - 30) > 2));
    },
  });
});

test("壊れた横断角度や不正な相互参照は捨て、元の車道幅と経路を残す", async () => {
  for (const extra of [
    [3, 180],
    [2, -1],
    [3, 0, 0],
    [3, 40, -1],
    [3, 18, 65],
    [2, 1.5],
    [1, 12],
    [2, 1, 1, 1],
  ]) {
    await runModel({
      rows: [...main, controls[0]],
      details: [[], [[2, ...extra]], [], []],
      inspect: ({ g }) => {
        assert.ok(Math.abs(g.attributes.roadWidth.getX(60) - 9.42) < 0.001);
        assert.equal(g.userData.tags[30], bits);
        assert.equal(g.attributes.markM.getZ(60), 0);
      },
    });
  }
});

test("幾何計測では初回描画の期限を過ぎた横断線も読み終えてから測る", async () => {
  await runModel({
    rows: [...main, ...lanes(), ...controls],
    details: [[], together, [], []],
    delayPacketMs: 240,
    inspect: ({ g }) => {
      const [x, z, u, v] = axis(g.attributes.crossPaint, 60);
      assert.ok(
        Math.abs(x - 64 - 3 / 128) < 1e-6 && Math.abs(z - 64 - 12 / 128) < 1e-6,
      );
      assert.ok(Math.abs(v / u + 0.25) < 1e-5);
    },
  });
});
