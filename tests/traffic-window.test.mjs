import { test } from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { trafficArrival, trafficFlow, vehiclePose } from "../drive/flow.ts";
import { ONE_WAY, UNPAVED } from "../drive/street-profile.ts";
import { trafficWindows } from "../drive/traffic-window.ts";

const road = {
  length: 1504,
  at: (t) => new Vector3(0, 0, (-t * 1504) / 69),
  widthAt: () => 7,
  tagsAt: () => 0,
  deck: () => 0,
};
const find = (cursor, time, style, id) =>
  trafficFlow(cursor, time, true, style).find((e) => e.id === id);

test("車輪の走行距離から通過時刻を求め、両方向の実際の位置と照合する", () => {
  let count = 0;
  for (const time of [0, 1.6, 107.3, 4891.2, 12470]) {
    const cursor = 220;
    for (const car of trafficFlow(cursor, time, true)) {
      for (const dt of [-9.3, 0, 0.7, 8]) {
        const other = find(cursor, time + dt, 0, car.id);
        if (!other) continue;
        assert.ok(Math.abs(trafficArrival(car, other.station) - (time + dt)) < 1e-7);
        count++;
      }
    }
  }
  assert.ok(count > 55);
});

test("すれ違い直前に通行可能区間が終わる車だけを、遠方から一貫して見送る", () => {
  // The oncoming car reaches the narrow road at 182 m. The observer is
  // already alongside it by then. The next legal stretch is much farther away.
  const blocked = (m) => m > 120 && m < 179.17;
  for (const patch of [
    { widthAt: (m) => (blocked(m) ? 2 : 7) },
    { widthAt: (m) => (blocked(m) ? NaN : 7) },
    ...[ONE_WAY, UNPAVED, 1 << 5].map((bits) => ({
      tagsAt: (m) => (blocked(m) ? bits : 0),
    })),
  ]) {
    const route = { ...road, ...patch };
    const windows = trafficWindows();
    for (const time of [119.5, 125, 134, 136.23, 136.23, 125, 136.23, 136.4, 146]) {
      const cursor = (time * 4) / 3;
      const car = find(cursor, time, 3079, 28);
      assert.ok(car);
      assert.ok(trafficWindows()(road, cursor, time, true, 4 / 3)(car));
      const admit = windows(route, cursor, time, true, 4 / 3);
      const pose = vehiclePose(route, car.station, car.direction, 2.3);
      assert.equal(!!pose, time !== 136.4);
      if (pose) assert.equal(admit(car), time === 146);
    }
  }
});

test("折り返した道で、沿道距離が離れても目の前に出る後続車を防ぐ", () => {
  const straight = {
    ...road,
    widthAt: (m) => (m > 150.65 && m < 168.65 ? 7 : 2),
  };
  const loop = {
    ...straight,
    at(t) {
      const angle = (t * road.length) / 14;
      return new Vector3(Math.cos(angle), 0, Math.sin(angle)).multiplyScalar(14 / 69);
    },
  };
  const time = 185, cursor = (time * 4) / 3;
  const car = find(cursor, time, 1878, -17);
  assert.ok(car && car.direction > 0 && cursor - car.station > 80);
  for (const route of [straight, loop]) {
    assert.ok(vehiclePose(route, car.station, car.direction, 2.3));
    assert.equal(trafficWindows()(route, cursor, time, true, 4 / 3)(car), route === straight);
  }
});

test("速度変更と一時停止で近くの車を隠さず、逆シークで判定を作り直す", () => {
  const route = { ...road, widthAt: (m) => (m < 473 ? 7 : 2) };
  const held = trafficWindows(), reset = trafficWindows();
  const start = 289.5, m = 386;
  const first = find(m, start, 540, -25);
  assert.ok(held(route, m, start, true, 4 / 3)(first));
  reset(route, m, start, true, 4 / 3);
  // Speed up to 12 km/h while the same car is passing.
  const cursor = m + 1 / 3, time = start + 0.1;
  const next = find(cursor, time, 540, -25);
  for (let i = 0; i < 3; i++) {
    assert.ok(held(route, cursor, time, true, 10 / 3)(next));
    assert.equal(reset(route, cursor, time, true, 10 / 3)(next), false);
  }
  for (const update of [held, reset])
    assert.equal(update(route, m, start, true, 4 / 3)(first), trafficWindows()(route, m, start, true, 4 / 3)(first));
});

test("長い道路でも通行属性の検索は視点の周辺に限り、同一フレームで共有する", () => {
  const cursor = 3000, time = 360;
  let samples = 0;
  const route = {
    ...road,
    length: 80000,
    at: (t) => new Vector3(0, 0, (-t * 80000) / 69),
    tagsAt(m) {
      samples++;
      assert.ok(Math.abs(m - cursor) < 250);
      return 0;
    },
  };
  const admit = trafficWindows()(route, cursor, time, false, 30 / 3.6);
  const cars = trafficFlow(cursor, time, false);
  assert.ok(cars.length > 1 && cars.every(admit));
  assert.ok(samples > 0 && samples < 500);
});

test("時刻0から選択した速度を使い、出発点に戻る車の残り時間を評価する", () => {
  const car = trafficFlow(0, 0, false, 2875).find((e) => e.id === 0);
  assert.ok(car);
  for (const kph of [8, 30, 80]) {
    const windows = trafficWindows();
    const pace = kph / 3.6;
    for (const t of [0, 0.1, 0.2, 0]) {
      const entry = trafficFlow(t * pace, t, false, 2875).find((e) => e.id === car.id);
      assert.ok(entry);
      assert.equal(windows(road, t * pace, t, false, pace)(entry), kph !== 8);
    }
  }
});

test("歩行者を追い越す地点が鋭い左折の内側になる走行を手前から除く", () => {
  const pace = 4 / 3, length = 1589.44, corner = 1403.2;
  const bend = (sign) => ({
    ...road,
    length,
    at(t) {
      const m = t * length;
      return new Vector3(sign * Math.max(0, m - corner), 0, -Math.min(m, corner))
        .multiplyScalar(1 / 69);
    },
  });
  for (const time of [1047, 1053, 1058]) {
    const cursor = time * pace;
    const entry = find(cursor, time, 149, -91);
    assert.ok(entry && entry.direction > 0);
    const t = trafficArrival(entry, 0, pace);
    const meeting = find(t * pace, t, 149, -91);
    assert.ok(Math.abs(meeting.station - t * pace) < 1e-6);
    for (const side of [-1, 1]) {
      const route = bend(side);
      assert.ok(vehiclePose(route, entry.station, 1, 2.3));
      assert.equal(trafficWindows()(route, cursor, time, true, pace)(entry), side > 0);
    }
  }
});
