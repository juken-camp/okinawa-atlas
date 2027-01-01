import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { cameraPath, driverHeading, steadyCamera, wrap } from "../drive/journey-camera.ts";

const rad = Math.PI / 180;
function road(sign = 1, base = 0) {
  const points = [new Vector3()];
  for (const [run, direction] of [[106, 17], [7.6, 11], [64, 122], [16, 116]]) {
    const yaw = (base + direction * sign) * rad;
    const dir = new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    points.push(points.at(-1).clone().addScaledVector(dir, run / 69));
  }
  const path = cameraPath(points);
  return { ...path, length: path.size * 69 };
}

function player(path, m) {
  const camera = steadyCamera();
  let from = m / path.length;
  return (elapsed, lift = 0, rate = 5, kph = 30) => {
    const dt = Math.min(elapsed || 1000 / 30, 180);
    const step = camera.follow(path, from, {
      car: true, kph, lift, rate, total: (path.length * 3.6) / kph,
      elapsed, dt, instant: false,
    });
    from = step.fraction;
    const { heading } = camera.advance(step.yaw, 0, from * path.length, dt, false);
    const view = driverHeading(
      path, from, heading, step.yaw, step.speed, step.near, lift, step.liftTurn,
    );
    assert.ok(Math.abs(wrap(view - heading)) <= 0.12 * (1 - lift) + 1e-9);
    return { from, heading, view };
  };
}

test("車の早送りで急な角を回る。回転速度をそろえ、反対向きでも同じテンポを保つ", () => {
  for (const sign of [1, -1]) {
    const path = road(sign, 130);
    const peak = [0, 0], jump = [0, 0];
    for (const phase of [0, 0.25, 0.5, 0.75]) {
      const frame = player(path, 84 + phase * 5 / 3.6);
      let previous, rate;
      for (let i = 0; i < 42; i++) {
        const { heading, view } = frame(i ? 1000 / 30 : 0);
        const angles = [heading, view];
        if (previous) {
          const next = angles.map((angle, j) => wrap(angle - previous[j]) / rad);
          for (const j of [0, 1]) {
            peak[j] = Math.max(peak[j], Math.abs(next[j]));
            if (rate) jump[j] = Math.max(jump[j], Math.abs(next[j] - rate[j]));
          }
          rate = next;
        }
        previous = angles;
      }
    }
    assert.ok(peak[1] < 12 && peak[1] < peak[0], peak.join(" → "));
    assert.ok(jump[1] < 6 && jump[1] < jump[0], jump.join(" → "));
  }
});

test("停止中に倍率・速度や高さを変えても目線に戻せる。上空では元の方位", () => {
  const path = road();
  const frame = player(path, 98);
  let first = frame(0);
  for (let i = 0; i < 11; i++) first = frame(1000 / 30);
  assert.ok(Math.abs(first.view - first.heading) > 0.001);
  for (const [rate, speed] of [[60, 80], [1, 3], [0, 30]]) {
    for (const lift of [0, 0.25, 0.5, 0.75, 1, 0.75, 0.5, 0.25, 0]) {
      const next = frame(0, lift, rate, speed);
      assert.equal(next.from, first.from);
      if (lift === 1) assert.equal(next.view, next.heading);
      if (lift === 0) assert.ok(Math.abs(wrap(next.view - first.view)) < 1e-9);
    }
  }
});

test("通常速度、極端な早送り、描画待ち、直線と両端は元の方向を保つ", () => {
  const path = road();
  const t = 113 / path.length;
  const direction = (u, speed, near = 0, p = path) =>
    driverHeading(p, u, 1.5, 1.57, speed, near, 0, 0);
  for (const v of [0, 8.33, 22.23, 75, 500]) assert.equal(direction(t, v), 1.5);
  for (const u of [0, 0.2, 1]) assert.equal(direction(u, 42), 1.5);
  for (const near of [0.15, 0.5, 1]) assert.equal(direction(t, 42, near), 1.5);
  assert.equal(direction(t, 42, 0, { ...path, meanYaw: undefined }), 1.5);
});

test("急な角で描画が遅れても、逆向きの補正が抜けて余計に回転しない", () => {
  for (const sign of [1, -1]) {
    const path = road(sign, 130);
    for (const gap of [135, 300]) {
      for (let m = 100; m <= 114; m += 0.5) {
        const frame = player(path, m - 12 * 5 / 3.6);
        frame(0);
        let before;
        for (let i = 0; i < 12; i++) before = frame(1000 / 30);
        const after = frame(gap);
        const base = sign * wrap(after.heading - before.heading);
        const shown = sign * wrap(after.view - before.view);
        assert.ok(shown <= Math.max(base, 0) + 1e-8);
      }
    }
  }
});

test("短い区間に左右の角が連なる場合は反対側の見越しを足さない", () => {
  const points = [[0, 90], [0, 0], [-13, 0], [-13, -70]]
    .map(([x, z]) => new Vector3(x / 69, 0, z / 69));
  const path = { ...cameraPath(points), length: 173 };
  assert.equal(driverHeading(path, 90 / 173, 1, 1.1, 42, 0, 0, 0), 1);
});
