import test from "node:test";
import assert from "node:assert/strict";
import {
  size,
  cells,
  roofSamples,
  skyExposure,
} from "../drive/sky-exposure.ts";
import { daylightMeter, lensGain, streetMeter } from "../drive/sky-meter.ts";

const eye = { x: 0, y: 1.5, z: 0 };
const sun = { x: 0.6, y: 0.8, z: 0 };
const east = { x: 1, y: 0, z: 0 },
  west = { x: -1, y: 0, z: 0 };
const probe = (v = 255) => new Uint8Array(size * size * cells * 4).fill(v);

test("空の開けた場所、縦向き、格子の外、失敗時は元の明るさを保つ", () => {
  const flat = probe();
  const get = (bytes = flat, p = eye, dir = east) =>
    streetMeter(bytes, eye, p, dir, sun);
  assert.equal(get(probe(0)), 0);
  assert.equal(get(new Uint8Array(10)), 0);
  assert.equal(get(flat, { ...eye, x: 100 }), 0);
  assert.equal(get(flat, { ...eye, y: 60 }), 0);
  assert.equal(get(flat, eye, { x: 0, y: 1, z: 0 }), 0);
  assert.ok(Math.abs(get() - 1) < 1e-6);
  const night = new Uint8Array(flat.length * 2);
  night.fill(255, flat.length);
  assert.equal(get(night), 0);
});

test("壁の方向、3mの格子を横切るカメラ、季節と空の見え方を滑らかに反映", () => {
  const box = roofSamples(0, 0, 0, [
    {
      y: 21,
      ring: [
        { x: 6, y: -19 },
        { x: 16, y: -19 },
        { x: 16, y: 19 },
        { x: 6, y: 19 },
      ],
    },
  ]);
  const field = skyExposure(box);
  const look = (p = eye, d = east) => streetMeter(field, box.origin, p, d, sun);
  assert.ok(look() > 0.5);
  assert.ok(look() > look(eye, west) + 0.3);
  for (let i = -15; i <= 15; i++) {
    const x = i * 1.5,
      y = 1.5;
    const left = look({ x: x - 0.0001, y, z: 0 });
    const right = look({ x: x + 0.0001, y, z: 0 });
    assert.ok(Math.abs(left - right) < 0.001);
  }
  for (let i = -180; i <= 180; i++) {
    const a = (i * Math.PI) / 180;
    const val = look(eye, { x: Math.sin(a), y: 0, z: Math.cos(a) });
    assert.ok(val >= 0 && val <= 1.00001);
  }
});

test("雨・夜・夕方の低い太陽・上空・トンネルの切替時に露出を重ねない", () => {
  assert.equal(lensGain(1, 0.8, 0, 0, 0, 0), 0.91);
  assert.equal(lensGain(1, 0.05, 0, 0, 0, 0), 0);
  for (let j = 0; j < 4; j++) {
    const state = [0, 0, 0, 0];
    state[j] = 1;
    assert.equal(lensGain(1, 0.9, ...state), 0);
    state[j] = 0.5;
    assert.equal(lensGain(1, 0.9, ...state), 0.455);
  }
});

test("走行中の露出は時間基準。日なたへ出る時は早く追随し、停止時は同じ場所を再現", () => {
  const frames = (fps, from, to) => {
    const apply = daylightMeter();
    let last = apply(from, 0, true);
    for (let k = 1; k <= fps; k++) {
      const value = apply(to, (k * 1000) / fps, true);
      assert.ok(value >= 1.08 && value < 2.16);
      assert.ok(to < from === value < last);
      last = value;
    }
    return last;
  };
  const shadow = frames(60, 0, 0.91);
  assert.ok(Math.abs(shadow - frames(20, 0, 0.91)) < 1e-6);
  const open = frames(60, 0.91, 0);
  assert.ok(open - 1.08 < 1.08 * 2 ** 0.91 - shadow);
  const meter = daylightMeter();
  assert.equal(meter(0, 0, true), 1.08);
  assert.ok(meter(0.9, 16, true) < 1.11);
  assert.equal(meter(0.9, 32, false), 1.08 * 2 ** 0.9);
  assert.equal(meter(0, 2600, true), 1.08);
});
