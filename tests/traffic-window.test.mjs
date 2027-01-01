import { test } from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { oncomingGap, trafficArrival, trafficFlow, vehiclePose } from "../drive/flow.ts";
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

test("同じ車線の最小車間の予測は実際の車列を超えない", () => {
  let checked = 0;
  for (const style of [0, 149, 1664, 3079, 4095]) {
    for (const time of [0, 13.7, 104.5, 356, 973.4, 4891.2, 12470]) {
      const cars = trafficFlow(220, time, false, style);
      for (let i = 1; i < cars.length; i++) {
        const front = cars[i - 1], back = cars[i];
        assert.equal(back.id, front.id + 2);
        const gap = oncomingGap(front.id, style);
        assert.ok(gap > 35 && gap <= back.station - front.station);
        checked++;
      }
    }
  }
  assert.ok(checked > 50);
});

test("狭い道の手前で減速し、車輪と車速を同期したまま後方へ抜ける", () => {
  const route = { ...road, widthAt: (m) => (m < 179.17 ? 2 : 7) };
  const style = 3079, pace = 4 / 3, dt = 0.08;
  const windows = trafficWindows();
  let prev, exit, count = 0;
  for (let i = 0; i < 380; i++) {
    const t = 130 + i * dt, m = t * pace;
    const raw = find(m, t, style, 30);
    if (!raw) break;
    const admit = windows(route, m, t, true, pace, style);
    const car = admit.approach(raw);
    const pose = vehiclePose(route, car.station, car.direction, 2.3);
    if (!pose) {
      exit ??= m - prev.station;
      continue;
    }
    assert.equal(exit, undefined);
    assert.ok(admit(car));
    assert.ok(car.station - 2.9 >= 179.17);
    assert.ok(Math.abs(car.station + car.distance - raw.station - raw.distance) < 1e-8);
    assert.ok(car.speed <= raw.speed && car.speed > 2);
    const behind = find(m, t, style, 32);
    if (behind) assert.ok(behind.station - car.station >= 17);
    if (prev) {
      const step = (prev.speed + car.speed) * dt * 0.5;
      assert.ok(Math.abs(prev.station - car.station - step) < 0.0001);
      assert.ok(Math.abs(car.distance - prev.distance - step) < 0.0001);
      assert.ok(Math.abs(prev.speed - car.speed) / dt < 0.8);
    }
    prev = car;
    count++;
  }
  assert.ok(count > 330 && exit > 27);
});

test("短い区間で減速する車の位置が一時停止と逆シークで一致する", () => {
  const route = {
    ...road,
    widthAt: (m) => (m > 71.25 && m < 150.7 ? 7 : 2),
  };
  const windows = trafficWindows(), pace = 4 / 3;
  function pass(t, currentPace = pace) {
    const m = t * pace;
    const raw = find(m, t, 1664, 14);
    const admit = windows(route, m, t, true, currentPace, 1664);
    const car = admit.approach(raw);
    assert.ok(car.station > raw.station && car.speed < raw.speed);
    assert.ok(vehiclePose(route, car.station, -1, 2.54));
    assert.ok(admit(car));
    return car;
  }
  const first = pass(70);
  assert.deepEqual(pass(70, 0), first);
  assert.deepEqual(pass(70, 10 / 3), first);
  assert.ok(pass(70.1, 10 / 3).station < first.station);
  assert.ok(pass(74).station > 74);
  assert.deepEqual(pass(70), first);
});

test("減速の余地がない道路と後続車、車モードには補正を加えない", () => {
  const time = 140, pace = 4 / 3, cursor = time * pace;
  const entry = find(cursor, time, 3079, 30);
  const following = trafficFlow(cursor, time, true, 3079).find((v) => v.direction > 0);
  const narrow = { ...road, widthAt: (m) => (m < 179.17 ? 2 : 7) };
  const short = { ...road, widthAt: (m) => (m < 220 || m > 268 ? 2 : 7) };
  for (const route of [road, short, narrow]) {
    const admit = trafficWindows()(route, cursor, time, true, pace, 3079);
    assert.equal(admit.approach(following), following);
    if (route !== narrow) assert.equal(admit.approach(entry), entry);
    const drive = trafficWindows()(route, cursor, time, false, pace, 3079);
    assert.equal(drive.approach(entry), entry);
  }
  for (const bits of [ONE_WAY, UNPAVED, 1 << 5]) {
    // The car's nominal position would reach the next usable road before
    // the decelerating car finishes this stretch.
    const route = { ...road, tagsAt: (m) => (m > 135 && m < 179.17 ? bits : 0) };
    const admit = trafficWindows()(route, cursor, time, true, pace, 3079);
    assert.equal(admit.approach(entry), entry);
    assert.equal(admit(entry), false);
  }
});

test("幅員が再び広がる地点より前で減速を終え、次の道路には持ち越さない", () => {
  const route = {
    ...road,
    widthAt: (m) => (m > 57 && m < 107.5 ? 2 : 7),
  };
  const windows = trafficWindows(), pace = 4 / 3;
  for (const t of [89, 102, 107, 109, 109.7]) {
    const cursor = t * pace;
    const raw = find(cursor, t, 2173, 20);
    assert.ok(raw);
    const admit = windows(route, cursor, t, true, pace, 2173);
    const car = admit.approach(raw);
    if (t <= 107) {
      assert.ok(car.station > raw.station && car.station > 110.4);
      assert.ok(vehiclePose(route, car.station, -1, 2.3));
      assert.ok(admit(car));
    } else {
      assert.equal(car, raw);
      assert.equal(!!vehiclePose(route, car.station, -1, 2.3), t > 109);
    }
  }
});

test("対向車がまだ54m先にいるときに歩行速度を上げても車は飛ばない", () => {
  const route = { ...road, widthAt: (m) => (m < 179.17 ? 2 : 7) };
  const start = 143, pace = 4 / 3, fast = 10 / 3;
  for (const dt of [1 / 60, 1 / 30, 0.5, 1, 2]) {
    const windows = trafficWindows();
    const sample = (t, m, speed) => {
      const admit = windows(route, m, t, true, speed, 3079);
      const car = admit.approach(find(m, t, 3079, 30));
      assert.ok(admit(car));
      return car;
    };
    const first = sample(start, start * pace, pace);
    assert.deepEqual(sample(start, start * pace, fast), first);
    const next = sample(start + dt, start * pace + fast * dt, fast);
    const step = (next.speed + first.speed) * dt / 2;
    assert.ok(Math.abs(first.station - next.station - step) < 0.02);
    assert.ok(Math.abs(next.speed - first.speed) < dt);
    assert.deepEqual(sample(start, start * pace, pace), first);
  }
});

test("非表示のまま通行区間を過ぎた車を後から減速させて出現させない", () => {
  const route = {
    ...road,
    widthAt: (m) => (m > 71.25 && m < 150.7 ? 7 : 2),
  };
  const windows = trafficWindows();
  for (const t of [72.5, 72.65, 72.7]) {
    const pace = t === 72.5 ? 1 / 3.6 : 4 / 3;
    const cursor = (t * 4) / 3;
    const raw = find(cursor, t, 1664, 14);
    const admit = windows(route, cursor, t, true, pace, 1664);
    const car = admit.approach(raw);
    const pose = vehiclePose(route, car.station, -1, 2.3);
    assert.equal(!!pose, t === 72.5);
    if (pose) assert.equal(admit(car), false);
    if (t === 72.7) {
      // Jumping directly into a pass at constant pace still reconstructs it.
      const fresh = trafficWindows()(route, cursor, t, true, pace, 1664);
      const moving = fresh.approach(raw);
      assert.ok(vehiclePose(route, moving.station, -1, 2.3));
      assert.ok(fresh(moving));
    }
  }
});

test("観察速度がない記録も徒歩・車ごとの初期速度で再現し、道路の範囲内だけを調べる", () => {
  const shoulder = {
    ...road,
    widthAt(d) {
      assert.ok(Number.isFinite(d));
      return d >= 162 && d < 176 ? 2.8 : 6;
    },
  };
  for (const walk of [false, true]) {
    const assumed = trafficWindows(), explicit = trafficWindows();
    const rate = walk ? 80 / 60 : 30 / 3.6;
    let samples = 0;
    for (const seconds of [0, 1.4, 4, 11, 11.2, 9, 15, 21, 25]) {
      const cursor = 126 + rate * seconds;
      const predict = (check) =>
        trafficFlow(cursor, seconds, walk, 0).map(car => {
          const item = check.approach(car);
          samples++;
          return [check(item), item.station, item.speed];
        });
      assert.deepEqual(
        predict(assumed(shoulder, cursor, seconds, walk, undefined, 0)),
        predict(explicit(shoulder, cursor, seconds, walk, rate, 0)),
      );
    }
    assert.ok(samples > 20);
  }
});
