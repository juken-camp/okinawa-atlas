import test from "node:test";
import assert from "node:assert/strict";
import { Camera, Scene, Vector3 } from "three";
import {
  advanceLift,
  bearings,
  cameraPath,
  smoothReturn,
  steadyCamera,
  wrap,
} from "../drive/journey-camera.ts";
import { stroll } from "../drive/roam.ts";

const rad = Math.PI / 180;
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + " vs " + b);
function path(...legs) {
  const points = [new Vector3()];
  for (const [metres, degrees] of legs) {
    const angle = degrees * rad;
    const v = new Vector3(-Math.sin(angle), 0, -Math.cos(angle));
    points.push(points.at(-1).clone().addScaledVector(v, metres / 69));
  }
  const curve = cameraPath(points);
  return { ...curve, length: curve.size * 69 };
}

test("方位の平均は道のりで重み付け。南をまたいでも重複点や端点で反転しない", () => {
  const route = path([0, 0], [3, 178], [0, 0], [9, -178], [0, 0]);
  close(route.meanYaw(0.5, 0.5), 181 * rad);
  close(route.meanYaw(0.25, 0.2), Math.PI);
  close(route.meanYaw(0, 0.15), 178 * rad);
  close(route.meanYaw(1, 0.15), 182 * rad);
  close(route.at(1.1).distanceTo(route.at(1)), 0);
  close(path().at(0.5).length(), 0);
  const back = path([20, 0], [20, 180]);
  for (const t of [0, 0.49, 0.5, 0.51, 1]) {
    const { lane, yaw } = bearings(back, t, false, 4.8, 0, 80);
    assert.ok(Number.isFinite(yaw));
    close(lane.length(), 1);
  }
});

test("急な角は前後に分けて旋回。倍率やフレーム位相で車線・車体の傾きは変えない", () => {
  const routes = [
    path([106, 17], [7.6, 11], [64, 122], [16, 116], [55, 87]),
    path([65, -62], [63, 30], [14, -67], [80, -41]),
  ];
  for (const [rate, fps, max, lift] of [
    [5, 30, 22, 0], [5, 15, 35, 0], [60, 30, 60, 0],
    [5, 30, 12, 1], [60, 30, 60, 1],
  ]) {
    const v = (rate * 30) / 3.6;
    for (const route of routes) {
      for (const start of [0, 0.25, 0.5, 0.75]) {
        const camera = steadyCamera();
        let previous;
        for (let frame = start; (frame * v) / fps < route.length; frame++) {
          const m = (frame * v) / fps;
          const t = m / route.length;
          const speed = camera.speed(v, m, 1000 / fps);
          const { yaw, lane, turn } = bearings(route, t, true, 30, lift, speed);
          const local = bearings(route, t, true, 30, 0);
          assert.deepEqual(lane, local.lane);
          assert.equal(turn, local.turn);
          const { heading } = camera.advance(yaw, 0, m, 1000 / fps, false);
          const gaze = new Vector3(-Math.sin(heading), 0, -Math.cos(heading));
          assert.ok(gaze.dot(lane) > (lift ? 0 : 0.35));
          if (previous !== undefined) {
            const degrees = Math.abs(wrap(heading - previous)) / rad;
            assert.ok(degrees < max, rate + "× " + m + "m " + degrees + "°");
          }
          previous = heading;
        }
      }
    }
  }
});

test("停止したカーブの向きは倍率の変更でも上空との往復でもずれない", () => {
  const c = steadyCamera();
  c.speed(40, 0, 0);
  c.advance(3, -0.1, 0, 0, false);
  const paused = c.advance(-2.8, -0.04, 1, 33, false);
  close(c.speed(500, 1, 1000), 40);
  const lifted = c.advance(-2.799, -0.04, 1, 33, false);
  close(lifted.heading - paused.heading, 0.001);
  c.advance(3.05, -0.04, 1, 160, false);
  const back = c.advance(-2.8, -0.04, 1, 33, false);
  close(back.heading, paused.heading);
  close(back.grade, paused.grade);
  const resumed = c.speed(500, 2, 33);
  assert.ok(resumed > 40 && resumed < 500);
  c.reset();
  close(c.speed(20, 0, 0), 20);
});

test("一振りで後方を見た状態からも正面復帰は短い側へ。自動旋回との重なりを抑える", () => {
  const from = 393 * 0.008;
  for (const fps of [6, 15, 30, 60]) {
    const pan = smoothReturn();
    pan.start(from, 0, false);
    let previous = wrap(from), frames = 0;
    while (pan.active) {
      const { yaw } = pan.step(1000 / fps);
      assert.ok(yaw >= previous && yaw <= 0);
      assert.ok((yaw - previous) / rad <= Math.min(20, 250 / fps));
      previous = yaw;
      assert.ok(++frames <= fps * 2.5);
    }
    close(previous, 0);
  }
  const pan = smoothReturn();
  function remaining(turn) {
    pan.start(-2, 0, false);
    for (let i = 0; i < 8; i++) pan.step(33);
    return Math.abs(pan.step(33, turn).yaw);
  }
  assert.ok(remaining(0.15) > remaining(0));
  pan.start(from, 0.5, true);
  assert.ok(!pan.active);
  close(pan.step(33).yaw, 0);
});

test("散策は着地したフレームの目線から開始。待機中は移動も取り消し後の再入場もない", (t) => {
  const element = () => ({
    dataset: {}, style: { setProperty() {} }, classList: { add() {}, remove() {} },
    querySelector: element, focus() {},
  });
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), { createElement: element });
  for (const [key, value] of Object.entries({
    document, window, matchMedia: () => ({ matches: false }),
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => original
      ? Object.defineProperty(globalThis, key, original)
      : delete globalThis[key]);
  }
  const panel = { ...element(), append(button) { this.open = button; } };
  const cam = new Camera();
  let playing = true, grounded = false, pauses = 0;
  const walk = stroll(panel, new Scene(), cam, () => { playing = false; pauses++; },
    () => {}, () => grounded);
  const key = type => window.dispatchEvent(Object.assign(new Event(type), { code: "KeyW" }));
  cam.position.y = 1.65;
  panel.open.onclick();
  assert.ok(!playing && !walk.active);
  assert.equal(panel.open.ariaDisabled, "true");
  panel.open.onclick();
  assert.equal(pauses, 1);
  assert.equal(panel.open.textContent, "散策準備中");
  key("keydown");
  walk.land();
  assert.ok(!walk.active && !walk.moving);
  walk.cancelPending();
  grounded = true;
  walk.land();
  assert.ok(!walk.active);
  assert.equal(panel.open.ariaDisabled, null);
  grounded = false;
  panel.open.onclick();
  cam.rotation.set(-0.17, 0.135, 0.004, "YXZ");
  cam.position.set(0.5, 1.449 / 69, 0);
  const start = cam.position.clone(), rotation = cam.quaternion.clone();
  grounded = true;
  walk.land();
  assert.ok(walk.active && !walk.moving);
  assert.equal(panel.open.ariaDisabled, null);
  assert.equal(panel.open.textContent, "周辺を歩く");
  const frame = () => walk.step(100, cam.rotation.y, 3.6, p => p.z * 0.08);
  close(frame(), 0);
  close(start.distanceTo(cam.position), 0);
  assert.deepEqual(cam.quaternion.toArray(), rotation.toArray());
  key("keydown");
  for (let n = 0; n < 6; n++) close(frame(), 0.1);
  close(walk.metres, 0.6);
  close((cam.position.y - walk.floor) * 69, 1.61 + 0.027 * Math.sin(0.6 * 8));
  close(cam.rotation.z, 0);
  close(cam.position.x, start.x - (0.6 * Math.sin(0.135)) / 69);
  key("keyup");
  close(frame(), 0);
  walk.leave();
});

test("目線と上空の切替は通常1.15秒。遅い端末でも一度に大きく動かさない", () => {
  for (const fps of [60, 30, 15, 10, 5, 2]) {
    const dt = 1000 / fps;
    for (const high of [false, true]) {
      let value = Number(!high), frames = 0;
      while (value !== Number(high)) {
        const next = advanceLift(value, high, dt, false);
        assert.ok(high ? next > value : next < value);
        assert.ok(Math.abs(value - next) <= 120 / 1150 + 1e-9);
        value = next;
        assert.ok(++frames < 80);
      }
      assert.ok(Math.abs(frames - 1150 / Math.min(dt, 120)) <= 1);
      close(advanceLift(0.35, high, dt, true), Number(high));
      close(advanceLift(0.35, high, -1, false), 0.35);
    }
    close(advanceLift(advanceLift(0.35, true, dt, false), false, dt, false), 0.35);
  }
});

test("正面に戻るまで早送りを保留し、小さな見回しと動作軽減ではすぐ再生", () => {
  for (const [yaw, tilt] of [[Math.PI, 0], [-1.2, 0.3], [0, 0.6], [0.15, 0]]) {
    const recenter = smoothReturn();
    recenter.start(yaw, tilt, false);
    let frames = 0;
    while (recenter.active) {
      assert.equal(recenter.aligning, Math.hypot(yaw, tilt) > 10 * rad);
      const next = recenter.step(1000 / 30);
      if (!recenter.active) {
        close(next.yaw, 0);
        close(next.tilt, 0);
      }
      assert.ok(++frames <= 31);
    }
    assert.equal(recenter.aligning, false);
    recenter.start(yaw, tilt, true);
    assert.equal(recenter.aligning, false);
    recenter.start(yaw, tilt, false);
    recenter.cancel();
    assert.equal(recenter.aligning, false);
  }
});

test("静止してから散策を再開しても、入力前の時間を歩幅や目線に加えない", (t) => {
  let now = 1000;
  const stick = {
    style: { setProperty() {} }, setPointerCapture() {}, hasPointerCapture: () => true,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
  };
  const element = () => ({
    dataset: {}, classList: { add() {}, remove() {} }, focus() {},
    querySelector: selector => selector === "#stick" ? stick : element(),
  });
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), { createElement: element });
  for (const [key, value] of Object.entries({
    document, window, performance: { now: () => now }, matchMedia: () => ({ matches: false }),
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => original
      ? Object.defineProperty(globalThis, key, original)
      : delete globalThis[key]);
  }
  const panel = { ...element(), append(button) { this.open = button; } };
  const cam = new Camera();
  cam.position.y = 1.449 / 69;
  const walk = stroll(panel, new Scene(), cam, () => {}, () => {});
  const key = (type, code) => window.dispatchEvent(Object.assign(new Event(type), { code }));
  const step = (dt, elapsed) => walk.step(dt, 0, 12, p => -p.z * 0.08, now + elapsed);
  panel.open.onclick();
  close(step(0, 0), 0);
  now += 650;
  key("keydown", "KeyW");
  close(step(180, -2), 0);
  close(walk.metres, 0);
  now += 5;
  key("keydown", "KeyW");
  close(step(180, 3), 0.008);
  close(walk.metres, 0.008 * 12 / 3.6);
  assert.ok(Math.abs(cam.position.y * 69 - 1.449) < 0.01);
  now += 19;
  close(step(16, 0), 0.016);

  key("keydown", "KeyS");
  assert.ok(!walk.moving);
  now += 5000;
  key("keyup", "KeyS");
  close(step(180, 4), 0.004);
  key("keyup", "KeyW");
  assert.ok(!walk.moving);

  const point = clientY => ({ clientX: 50, clientY, pointerId: 4 });
  stick.onpointerdown(point(49));
  assert.ok(!walk.moving);
  now += 5000;
  stick.onpointermove(point(19));
  now += 6;
  stick.onpointermove(point(17));
  close(step(180, 2), 0.008);
  now += 330;
  close(step(180, 0), 0.14);
  stick.onpointerup();
  close(step(180, 0), 0);
  assert.ok(!walk.moving);
});
