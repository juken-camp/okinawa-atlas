import test from "node:test";
import assert from "node:assert/strict";
import { canLook, eyeFov, lookDrag, lookTilt } from "../drive/camera-look.ts";
import { smoothReturn } from "../drive/journey-camera.ts";

const point = { clientX: 13, clientY: 245, pointerId: 4, pointerType: "touch" };
const rad = Math.PI / 180;
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + " vs " + b);
function stroke(w, h, options = {}) {
  const start = { ...point, pointerType: options.type ?? point.pointerType };
  const drag = lookDrag(
    start, options.yaw ?? 0, options.tilt ?? 0, w, h, eyeFov(w, h),
  );
  assert.equal(drag.id, point.pointerId);
  return (dx, dy = 0, high = false) =>
    drag.move(point.clientX + dx, point.clientY + dy, high);
}

test("指先の小さな揺れを除外。最初の動きと画像の移動方向、縦横の感度を合わせる", () => {
  for (const [w, h] of [[320, 820], [393, 852], [852, 393], [1366, 768]]) {
    const move = stroke(w, h);
    const pixels = h / (2 * Math.tan(eyeFov(w, h) * rad / 2));
    for (const sign of [-1, 1]) {
      assert.deepEqual(move(sign * 3, sign * 3), { yaw: 0, tilt: 0 });
      assert.ok(sign * move(sign * 4).yaw > 0);
      assert.ok(sign * move(0, sign * 4).tilt > 0);
      const small = move(sign * 20, sign * 20);
      for (const angle of [small.yaw, small.tilt]) {
        const shift = sign * Math.tan(angle) * pixels;
        assert.ok(shift > 15 && shift < 23, shift);
      }
    }
    assert.ok(stroke(w, h, { type: "mouse" })(0.5).yaw > 0);
    assert.equal(stroke(w, h, { type: "pen" })(1).yaw, 0);
  }
});

test("長い一振りで真後ろまで。分割されたドラッグや往復でも角度は同じ", () => {
  for (const [w, h] of [[320, 820], [393, 852], [852, 393], [1366, 768]]) {
    for (const sign of [1, -1]) {
      const direct = stroke(w, h);
      const move = stroke(w, h);
      let previous = 0;
      for (let n = 1; n <= w; n++) {
        const dx = sign * n;
        const current = move(dx, n / 4);
        const delta = sign * (current.yaw - previous);
        assert.ok(delta >= -1e-10 && delta < 0.015);
        previous = current.yaw;
      }
      close(previous, sign * Math.PI);
      close(move(sign * (w - 24)).yaw, sign * Math.PI);
      assert.deepEqual(move(sign * 85, 21), direct(sign * 85, 21));
      assert.deepEqual(move(0, 0), { yaw: 0, tilt: 0 });
      const returnView = smoothReturn();
      returnView.start(previous, 0, false);
      let angle = previous;
      while (returnView.active) {
        const next = returnView.step(1000 / 30);
        assert.ok(Math.abs(next.yaw - angle) < 9 * rad);
        angle = next.yaw;
      }
      close(angle, 0);
    }
  }
});

test("見回しの開始姿勢を保ち、傾きは上下限内。上空では水平回転だけを使う", () => {
  const move = stroke(393, 852, { yaw: -0.4, tilt: 0.15 });
  assert.equal(move(41, 1500).tilt, 1.1);
  assert.equal(move(41, -1500).tilt, -0.95);
  assert.equal(move(41, 30, true).tilt, 0);
  close(move(41, 30, true).yaw, move(41).yaw);
  assert.deepEqual(move(0, 0), { yaw: -0.4, tilt: 0.15 });
});

test("画角は縦長・横長で元の値を保ち、正方形をまたいでも連続", () => {
  assert.equal(eyeFov(393, 852), 83);
  assert.equal(eyeFov(852, 393), 62);
  assert.equal(eyeFov(720, 720), 72.5);
  for (const height of [320, 720, 1366]) {
    let previous = 83;
    for (let w = 1; w <= 2 * height; w++) {
      const fov = eyeFov(w, height);
      assert.ok(fov >= 62 && fov <= previous + 1e-10);
      assert.ok(previous - fov < 0.21);
      previous = fov;
    }
    assert.equal(previous, 62);
  }
});

test("散策中は左指で移動しながら右指で見回せる。車内の追加タッチは無視", () => {
  for (const pointerType of ["touch", "mouse", "pen"]) {
    const primary = { pointerType, isPrimary: true };
    const second = { pointerType, isPrimary: false };
    assert.equal(canLook(primary, false), true);
    assert.equal(canLook(primary, true), true);
    assert.equal(canLook(second, false), false);
    assert.equal(canLook(second, true), pointerType === "touch");
  }
});

test("上空への移行中は画面に触れても傾きを維持し、真上でのみ解除", () => {
  for (const tilt of [-0.95, 0, 0.25, 1.1]) {
    const drag = lookDrag(point, 0, tilt, 393, 852, 83);
    for (const lift of [0, 0.1, 0.5, 0.99]) {
      const nudge = drag.move(point.clientX + 1, point.clientY, true, lift);
      close(nudge.tilt, tilt);
      close(nudge.yaw, 0);
      const pan = drag.move(point.clientX + 60, point.clientY + 40, true, lift);
      assert.ok(pan.yaw > 0);
      close(pan.tilt, tilt);
      close(lookTilt(tilt, 0.1, true, lift), tilt);
    }
    close(drag.move(100, 180, true, 1).tilt, 0);
    close(lookTilt(tilt, -0.1, true, 1), 0);
    close(lookTilt(tilt, 0.1, false, 0.8), Math.min(1.1, tilt + 0.1));
  }
});
