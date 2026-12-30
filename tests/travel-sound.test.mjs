import test from "node:test";
import assert from "node:assert/strict";
import { footfalls, powertrain } from "../drive/travel-sound.ts";

function walk(kph, playback, fps, roaming = false) {
  const feet = footfalls(), contacts = [];
  for (let i = 0; i <= 8 * fps; i++) {
    const t = i / fps, metres = t * (kph / 3.6) * playback;
    const phase = roaming ? metres * 8 : 2 * (metres * 4.25);
    if (feet.update(phase, kph, playback, t))
      contacts.push({ t, left: feet.left });
  }
  return contacts;
}

test("歩行カメラの上下動の谷と左右に合わせる。低速・走行・2倍・散策", () => {
  for (const [kph, rate, roaming] of [
    [1, 1], [4.8, 1], [12, 1], [4.8, 2], [4.8, 1, true], [12, 1, true],
  ]) {
    for (const fps of [8, 15, 30, 60]) {
      const observed = walk(kph, rate, fps, roaming);
      // Successive minima of camera.position.y
      // occur at 3π/2 + 2nπ, with the sign of the lateral sway alternating.
      const omega = (roaming ? 8 : 8.5) * rate * kph / 3.6;
      let i = 0;
      for (;; i++) {
        const trough = (1.5 + 2 * i) * Math.PI;
        const t = trough / omega;
        if (t > 8) break;
        const event = observed[i];
        assert.ok(event && t <= event.t && event.t - t <= 1 / fps);
        assert.equal(event.left, Math.sin(trough / 2) > 0);
      }
      assert.equal(observed.length, i);
    }
  }
});

test("高速プレビューの足音は左右を保ち、シーク・停止後・遅れたフレームで連打しない", () => {
  for (const rate of [5, 10, 30, 60]) {
    const hits = walk(4.8, rate, 30);
    assert.ok(hits.length > 10 && hits.length < 28);
    for (let i = 1; i < hits.length; i++) {
      assert.notEqual(hits[i - 1].left, hits[i].left);
      assert.ok(hits[i].t - hits[i - 1].t > 0.28);
    }
  }
  const feet = footfalls();
  const hear = (m, t) => feet.update(m * 8.5, 4.8, 1, t);
  assert.ok(!hear(0, 0) && hear(0.6, 0.45));
  feet.reset();
  assert.ok(!hear(100.4, 1) && !hear(100.4, 2));
  assert.ok(!hear(16, 3) && !hear(19, 4) && !hear(19, 4.1));
});

function cruise(kph, slope = 0) {
  const p = powertrain();
  p.update(kph, 100, 0, slope);
  return p;
}

test("定速時の回転数は1〜80 km/hの全域で連続し、低速の発進と途中再開を区別", () => {
  let last = 840;
  for (let i = 1; i <= 800; i++) {
    const { rate, initial } = cruise(i / 10);
    const rpm = rate * 1800;
    assert.ok(rpm > last && rpm - last < 6 && rpm < 2500);
    assert.equal(rate, initial);
    last = rpm;
  }
  const p = powertrain();
  p.update(1, 0, 0);
  assert.ok(p.initial < p.rate && p.rate < 0.53);
  p.reset();
  assert.equal(p.level, 0);
  p.update(53, 190, 1);
  assert.equal(p.initial, cruise(53).rate);
  assert.equal(p.level, cruise(53).level);
});

test("発進・加減速・登降坂の負荷。一定速に戻ると過渡的な強調は消える", () => {
  const p = cruise(5), fast = cruise(38), slow = cruise(5);
  p.update(38, 14, 0.05);
  assert.ok(p.level > fast.level && p.frequency > fast.frequency && p.rate > fast.rate);
  for (let i = 2; i <= 60; i++) p.update(38, 14 + i, i * 0.05);
  assert.ok(Math.abs(p.level - fast.level) < 1e-5);
  p.update(5, 74, 3.05);
  assert.ok(p.level < slow.level && p.frequency < slow.frequency);
  const up = cruise(38, 0.08), down = cruise(38, -0.08);
  assert.equal(cruise(38, NaN).level, fast.level);
  assert.ok(up.level > fast.level && down.level < fast.level);
  up.update(38, 101, 0.016, -0.08);
  assert.ok(up.level > fast.level);
});
