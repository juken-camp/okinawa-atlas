import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "three";
import { cameraPath, steadyCamera, wrap } from "../drive/journey-camera.ts";
import { streetClock } from "../drive/street-clock.ts";

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + " vs " + b);
function polyline(points) {
  const p = cameraPath(points.map(([x, z]) => new Vector3(x / 69, 0, z / 69)));
  return { ...p, length: p.size * 69 };
}
const bends = polyline([
  [0, 0], [0, -127], [185, -127], [185, -130], [185, -292], [82, -292],
]);
const line = polyline([[0, 0], [0, -850]]);

function play(route, rate, fps, car = true, kph = 30, instant = false) {
  const clock = streetClock();
  const camera = steadyCamera();
  const total = (route.length * 3.6) / kph;
  const factor = rate || total / 60;
  let from = 0, heading, peak = 0, frames = 0, slowed = 0;
  while (from < 1) {
    const elapsed = frames ? 1000 / fps : 0;
    const dt = Math.min(elapsed, 180);
    const step = camera.follow(route, from, {
      car, kph, rate, total, elapsed, dt, instant, lift: 0,
    });
    const { fraction, yaw } = step;
    const m = fraction * route.length;
    const pose = camera.advance(yaw, 0, m, dt, instant);
    if (heading !== undefined) {
      peak = Math.max(peak, Math.abs(wrap(pose.heading - heading)));
      const full = Math.min(1, from + (elapsed * factor) / 1000 / total);
      const normal = Math.min(full, from + elapsed / 1000 / total);
      assert.ok(fraction > from && fraction >= normal && fraction <= full);
      if (fraction < full) slowed++;
    }
    clock.advance(true, true, (fraction - from) * total, dt, 0);
    close(clock.seconds, fraction * total);
    close(step.factor, factor);
    heading = pose.heading;
    from = fraction;
    assert.ok(++frames < 20000);
  }
  close(clock.seconds, total);
  return { peak, slowed, seconds: (frames - 1) / fps, total };
}

test("急な曲がり角の早送り。角を過ぎても遅れを取り返すジャンプをしない", () => {
  for (const fps of [15, 30]) {
    for (const instant of [false, true]) {
      const car = play(bends, 60, fps, true, 30, instant);
      assert.ok(car.slowed > 0);
      assert.ok(car.peak < (fps === 15 ? 0.5 : 0.39));
      assert.ok(car.total / car.seconds > 44);
      const walk = play(bends, 60, fps, false, 4.8, instant);
      assert.ok(walk.peak < 0.35);
      assert.ok(walk.total / walk.seconds > 52);
    }
  }
  assert.equal(play(line, 60, 15).slowed, 0);
});

test("等速と全体を1分は曲がり角でも固定時刻。短い経路に低速の指定も可能", () => {
  const normal = play(bends, 1, 30);
  assert.equal(normal.slowed, 0);
  assert.ok(Math.abs(normal.total - normal.seconds) < 0.034);
  for (const path of [bends, line, polyline([[1, 0], [1, -1], [2, -1]])]) {
    const preview = play(path, 0, 30);
    assert.equal(preview.slowed, 0);
    assert.ok(Math.abs(preview.seconds - 60) < 0.034);
  }
});

test("一時停止中の倍率・移動速度の変更、上空往復、シークで視点と時刻を保持", () => {
  const c = steadyCamera();
  const sample = (from, rate, kph, lift = 0, elapsed = 0) => {
    const frame = {
      car: true, kph, rate, total: (bends.length * 3.6) / kph,
      dt: 100, elapsed, lift, instant: false,
    };
    const step = c.follow(bends, from, frame);
    const m = step.fraction * bends.length;
    const pose = c.advance(step.yaw, -0.08, m, 100, false);
    return { ...step, ...pose };
  };
  const here = 122 / bends.length;
  const before = sample(here, 1, 10);
  sample(here, 60, 80, 1);
  const paused = sample(here, 60, 80);
  for (const key of ["heading", "grade", "turn", "swayRate", "fraction"]) {
    close(paused[key], before[key]);
  }
  assert.equal(paused.factor, 60);
  assert.ok(sample(here, 60, 80, 0, 33).fraction > here);
  c.reset();
  const sought = sample(0.97, 2, 48);
  assert.equal(sought.fraction, 0.97);
  assert.equal(sought.swayRate, 2);
  close(sought.heading, sought.yaw);
});

function atCorner() {
  const camera = steadyCamera(), dt = 1000 / 30;
  const sample = (fraction, elapsed = 0, rate = 1, instant = false, lift = 0) => {
    const step = camera.follow(bends, fraction, {
      car: true, kph: 30, total: bends.length * 3.6 / 30, elapsed, rate, dt, instant, lift,
    });
    const m = step.fraction * bends.length;
    const pose = camera.advance(step.yaw, -0.15 + 0.005 * (m - 120), m, dt, instant);
    return { ...step, ...pose };
  };
  let stopped = sample(110 / bends.length);
  for (let i = 0; i < 48; i++) stopped = sample(stopped.fraction, dt);
  return { camera, sample, stopped, dt };
}

test("曲がり角で小さくシークしても、距離は正確に変わり、停止中の視線が急に跳ばない", () => {
  for (const offset of [0, -0.1, 0.1]) {
    for (const rate of [1, 60]) {
      const { camera, sample, stopped, dt } = atCorner();
      const target = stopped.fraction + offset / bends.length;
      camera.seek();
      camera.seek(); // One render for successive slider events.
      const nudged = sample(target, 0, rate);
      close(nudged.fraction, target);
      const tolerance = !offset ? 1e-8 : rate === 1 ? 0.045 : 0.08;
      assert.ok(Math.abs(wrap(nudged.heading - stopped.heading)) < tolerance);
      assert.ok(Math.abs(nudged.grade - stopped.grade) < (offset ? 0.001 : 1e-8));
      sample(target, 0, rate, false, 1);
      const back = sample(target, 0, rate);
      close(back.grade, nudged.grade);
      close(wrap(back.heading - nudged.heading), 0);
      assert.ok(sample(target, dt, rate).fraction > target);
    }
  }
});

test("遠いシーク・動きを減らす設定・リセットは直前の曲がり角を持ち越さない", () => {
  for (const [distance, instant, reset] of [[8, false, false], [0.1, true, false], [0.1, false, true]]) {
    const { camera, sample, stopped } = atCorner();
    const target = stopped.fraction + distance / bends.length;
    camera.seek();
    if (reset) camera.reset();
    const sought = sample(target, 0, 60, instant);
    camera.reset();
    const direct = sample(target, 0, 60, instant);
    for (const key of ["heading", "grade", "turn", "swayRate", "fraction"]) {
      close(sought[key], direct[key]);
    }
  }
});

test("倍率変更後に少しずつ前後へシークしても、古い先読みは距離とともに消える", () => {
  const { camera, sample, stopped } = atCorner();
  let previous = stopped;
  for (let i = 1; i <= 120; i++) {
    const target = stopped.fraction + Math.min(i, 120 - i) * 0.1 / bends.length;
    camera.seek();
    const step = sample(target, 0, 60);
    close(step.fraction, target);
    assert.ok(step.swayRate >= previous.swayRate - 1e-8 && step.swayRate <= 60 + 1e-8);
    assert.ok(Math.abs(wrap(step.heading - previous.heading)) < 0.18);
    previous = step;
  }
  assert.ok(previous.swayRate > 45);
  camera.seek();
  const same = sample(stopped.fraction, 0, 1);
  close(wrap(same.heading - previous.heading), 0);
  close(same.grade, previous.grade);
  close(same.swayRate, previous.swayRate);
});

test("長い描画待ちと折り返しでも進行を止めず到着できる", () => {
  const back = polyline([[0, 0], [0, -51], [0, -51], [0, 80]]);
  const preview = play(back, 5, 2);
  assert.ok(preview.seconds < preview.total + 0.5);
  assert.ok(Number.isFinite(preview.peak));
});

test("スマホの目線で緩やかに出口を追い、左右の鋭い角で前方18mを見失わない", () => {
  const rad = Math.PI / 180;
  for (const sign of [-1, 1]) {
    const angle = sign * 105 * rad;
    const path = polyline([
      [0, 0], [0, -110],
      [-170 * Math.sin(angle), -110 - 170 * Math.cos(angle)],
    ]);
    const camera = steadyCamera();
    let from = 88 / path.length, previous;
    const sample = (elapsed, rate = 5, lift = 0) => {
      const step = camera.follow(path, from, {
        car: true, kph: 30, rate, total: path.length * 3.6 / 30,
        dt: 180, elapsed, lift, instant: false,
      });
      from = step.fraction;
      return camera.advance(step.yaw, 0, from * path.length, 180, false).heading;
    };
    for (let i = 0; i < 6; i++) {
      const heading = sample(i ? 500 : 0);
      if (previous !== undefined) {
        assert.ok(Math.abs(wrap(heading - previous)) < 33 * rad);
      }
      const ahead = path.at(from + 18 / path.length).sub(path.at(from));
      const target = Math.atan2(-ahead.x, -ahead.z);
      assert.ok(Math.abs(wrap(target - heading)) < 22 * rad);
      if (i === 2) {
        const stop = from;
        close(sample(0, 60), heading);
        sample(0, 60, 1);
        close(sample(0, 5), heading);
        close(from, stop);
      }
      previous = heading;
    }
  }
});

test("早送り中の長いフレームを抑え、次のフレームに遅れを持ち越さない", () => {
  for (const car of [true, false]) {
    const kph = car ? 30 : 4.8;
    const camera = steadyCamera();
    const total = (line.length * 3.6) / kph;
    const clock = streetClock();
    let from = 0;
    function tick(elapsed, rate = 60) {
      const dt = Math.min(elapsed, 180);
      const s = camera.follow(line, from, {
        car, kph, lift: 0, rate, total, dt, elapsed, instant: false,
      });
      const m = s.fraction * line.length;
      camera.advance(s.yaw, 0, m, dt, false);
      const seconds = (s.fraction - from) * total;
      clock.advance(true, true, seconds, dt, 0);
      close(clock.seconds, s.fraction * total);
      close(s.factor, rate || total / 60);
      from = s.fraction;
      return seconds;
    }
    tick(0);
    const delayed = tick(500);
    assert.ok(delayed >= 0.5);
    assert.ok(delayed * kph / 3.6 < (car ? 100 : 35));
    close(tick(0), 0);
    for (const fps of [15, 30, 60]) close(tick(1000 / fps), 60 / fps);
    for (const rate of [1, 2, 0]) close(tick(500, rate), (rate || total / 60) / 2);
  }
});

test("平行な通りの間の連続カーブを低fpsの早送りでも画面に入れる", () => {
  for (const sign of [1, -1]) {
    const path = polyline([
      [0, 0], [0, -28], [38 * sign, -28], [38 * sign, -450],
    ]);
    const camera = steadyCamera();
    const total = path.length * 3.6 / 30;
    let from = 0, previous, sawTurn = false, count = 0;
    while (from < 1) {
      const s = camera.follow(path, from, {
        car: true, kph: 30, lift: 0, rate: 60, total,
        dt: 180, elapsed: count ? 500 : 0, instant: false,
      });
      const m = s.fraction * path.length;
      const h = camera.advance(s.yaw, 0, m, 180, false).heading;
      if (previous !== undefined) {
        assert.ok(s.fraction > from);
        assert.ok(Math.abs(wrap(h - previous)) < 0.48);
      }
      if (m >= 20 && m <= 66 && -sign * h > 1) sawTurn = true;
      previous = h;
      from = s.fraction;
      assert.ok(++count < 40);
    }
    assert.ok(sawTurn);
  }
});

test("描画待ち後のカーブで停止したまま倍率や見下ろす高さを変えても位置と視線を保持", () => {
  const camera = steadyCamera();
  const total = bends.length * 3.6 / 30;
  let from = 101 / bends.length;
  function tick(elapsed, rate, lift) {
    const s = camera.follow(bends, from, {
      car: true, kph: 30, lift, rate, total, dt: 180, elapsed, instant: false,
    });
    from = s.fraction;
    return camera.advance(s.yaw, -0.08, from * bends.length, 180, false).heading;
  }
  tick(0, 60, 0);
  const heading = tick(500, 60, 0);
  const stopped = from;
  close(tick(0, 1, 0), heading);
  tick(0, 2, 1);
  close(tick(0, 0, 0), heading);
  close(stopped, from);
  tick(500, 1, 0);
  close(from, stopped + 0.5 / total);
});

test("動きの軽減中も低fpsの自動再生だけ旋回を抑え、停止・シークは即時反映", () => {
  const angle = 105 * Math.PI / 180;
  const bend = polyline([
    [0, 0], [0, -32], [300 * Math.sin(angle), -32 - 300 * Math.cos(angle)],
  ]);
  for (const instant of [true, false]) {
    const camera = steadyCamera();
    const total = bend.length * 3.6 / 80;
    let from = 0;
    function sample(elapsed, rate = 60, lift = 0) {
      const step = camera.follow(bend, from, {
        car: true, kph: 80, total, rate, lift, dt: 180, elapsed, instant,
      });
      from = step.fraction;
      const { heading } = camera.advance(step.yaw, 0, from * bend.length, 180, instant);
      return { heading, target: step.yaw };
    }
    let last = sample(0).heading;
    for (let i = 0; i < 4; i++) {
      const { heading } = sample(500);
      assert.ok(Math.abs(wrap(heading - last)) < 0.63);
      const stopped = from;
      close(sample(0, 1).heading, heading);
      sample(0, 1, 1);
      close(sample(0).heading, heading);
      close(from, stopped);
      last = heading;
    }
    camera.reset();
    from = 0.83;
    const seek = sample(0);
    close(seek.heading, seek.target);
    close(from, 0.83);
  }
});

test("時速80km・2fpsの早送りでも左右の急カーブで出口を画角内に保つ", () => {
  for (const side of [-1, 1]) {
    const angle = side * 105 * Math.PI / 180;
    const route = polyline([
      [0, 0], [0, -70], [300 * Math.sin(angle), -70 - 300 * Math.cos(angle)],
    ]);
    for (const instant of [false, true]) {
      const camera = steadyCamera();
      const total = route.length * 3.6 / 80;
      let from = 0, heading = 0;
      // A 393 × 852 phone sees about 22° to each side. Keep a point
      // 18 m down the street in view before and after crossing the turn.
      for (let i = 0; from * route.length < 100; i++) {
        const elapsed = i ? 500 : 0;
        const dt = Math.min(180, elapsed);
        const step = camera.follow(route, from, {
          car: true, kph: 80, rate: 5, total, dt, elapsed, instant, lift: 0,
        });
        const t = step.fraction, m = t * route.length;
        const pose = camera.advance(step.yaw, 0, m, dt, instant);
        const target = route.at(t + 18 / route.length).sub(route.at(t));
        const aim = Math.atan2(-target.x, -target.z);
        assert.ok(Math.abs(wrap(pose.heading - aim)) < 0.38);
        assert.ok(Math.abs(wrap(pose.heading - heading)) < 0.63);
        assert.ok(t >= from + elapsed / 1000 / total - 1e-10);
        assert.ok(t <= from + 5 * elapsed / 1000 / total + 1e-10);
        from = t;
        heading = pose.heading;
      }
    }
  }
});

const island = polyline([
  [0, 0], [0, -21800], [4200, -21800], [4200, -33900],
  [4200, -33900], [600, -33900], [600, -62000], [-7200, -62000],
]);

function overview(route, car = true, kph = car ? 30 : 4.8) {
  const camera = steadyCamera(), total = route.length * 3.6 / kph;
  return {
    total,
    reset: camera.reset,
    step(from, elapsed, rate = 0, lift = 0) {
      const dt = Math.min(180, elapsed);
      const step = camera.follow(route, from, {
        car, kph, total, elapsed, dt, lift, rate, instant: false,
      });
      const pose = camera.advance(step.yaw, 0, route.length * step.fraction, dt, false);
      return { ...step, ...pose };
    },
  };
}

test("長距離を1分。直線と曲がり角で時間を分け、車も徒歩も同じ時刻に到着", () => {
  for (const car of [true, false]) {
    for (const cadence of [[1000 / 30], [125], [18, 37, 64, 135, 330]]) {
      const play = overview(island, car), clock = streetClock();
      let elapsed = 0, frame = 0, from = 0, fastest = 0, peak = 0, bend = 0;
      let previous = play.step(0, 0);
      while (elapsed < 60000 - 1e-6) {
        const ms = Math.min(cadence[frame++ % cadence.length], 60000 - elapsed);
        const next = play.step(from, ms);
        assert.ok(next.paced && next.fraction > from);
        close(next.factor, play.total / 60);
        const ratio = (next.fraction - from) * 60000 / ms;
        assert.ok(ratio <= 1.27 + 1e-7);
        if (ratio < 0.5) bend++;
        fastest = Math.max(fastest, ratio);
        peak = Math.max(peak, Math.abs(wrap(next.heading - previous.heading)));
        clock.advance(true, true, (next.fraction - from) * play.total, ms, 0);
        close(clock.seconds, next.fraction * play.total);
        previous = next;
        from = next.fraction;
        elapsed += ms;
        if (elapsed < 60000 - 1e-6) assert.ok(from < 1);
      }
      assert.equal(from, 1);
      close(clock.seconds, play.total);
      assert.ok(bend > 0 && fastest > 1);
      if (cadence[0] < 40 && cadence.length === 1) assert.ok(peak < Math.PI / 4);
    }
  }
});

test("1分の早送りはシーク後も同じ位置から再開し、停止中の見回しと倍率変更でずれない", () => {
  const play = overview(island);
  for (let tick = 0; tick <= 10000; tick++) {
    const from = (tick % 2 ? tick : 10000 - tick) / 10000;
    play.reset();
    const fixed = play.step(from, 0);
    assert.equal(fixed.fraction, from);
    const p = play.step(from, 10), q = play.step(p.fraction, 25);
    play.reset();
    close(play.step(from, 35).fraction, q.fraction);
    if (from < 1) assert.ok(p.fraction > from);
  }
  const stop = 21790 / island.length;
  for (const rate of [0, 1, 5, 60]) {
    play.reset();
    const before = play.step(stop, 0, rate);
    const next = rate ? 0 : 60;
    play.step(stop, 0, next, 1);
    const restored = play.step(stop, 0, next);
    assert.equal(restored.fraction, stop);
    close(restored.heading, before.heading);
    close(restored.swayRate, before.swayRate);
  }
});

test("通常の倍率・短距離・長い直線に1分用の補正を適用しない", () => {
  const straight = polyline([[0, 0], [0, -85000]]);
  for (const route of [island, straight, bends]) {
    for (const rate of [0, 1, 2, 5, 10, 30, 60]) {
      if (route === island && !rate) continue;
      const play = overview(route);
      const step = play.step(0, 25, rate);
      assert.equal(step.paced, false);
      close(step.fraction, rate ? 0.025 * rate / play.total : 0.025 / 60);
    }
  }
});
