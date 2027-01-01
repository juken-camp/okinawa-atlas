import assert from "node:assert/strict";
import test from "node:test";
import {
  Float32BufferAttribute, InterleavedBuffer, InterleavedBufferAttribute, Vector3,
} from "three";
import { bearings, cameraPath } from "../drive/journey-camera.ts";
import { viewerPoint } from "../drive/camera-track.ts";

function route(vertices) {
  const p = cameraPath(vertices.map(([x, z]) => new Vector3(x / 69, 0, z / 69)));
  return { ...p, length: p.size * 69 };
}

function offset(path, at) {
  const n = Math.ceil(path.length / 1.5);
  const values = Array.from({ length: n + 1 }, (_, k) => at(k * path.length / n));
  return new Float32BufferAttribute(values.flatMap(v => [v, v]), 1);
}

function frame(p, values, m) {
  const t = m / p.length;
  const { lane } = bearings(p, t, false, 4.8, 0);
  const i = t * (values.count / 2 - 1);
  const u = values.getX(2 * Math.floor(i)), v = values.getX(2 * Math.ceil(i));
  const shift = u + (v - u) * (i % 1);
  const eye = viewerPoint(p, values, t);
  const centre = p.at(t).multiplyScalar(69);
  const x = eye ? eye.x * 69 : centre.x + lane.z * shift;
  const z = eye ? eye.z * 69 : centre.z - lane.x * shift;
  return { x, z, lane };
}

function scan(p, values, middle) {
  let previous, reverse = 0, speed = 0;
  for (let k = -280; k <= 280; k++) {
    const b = frame(p, values, middle + k * 0.05);
    if (previous) {
      const dx = b.x - previous.x, dz = b.z - previous.z;
      reverse += Math.max(0, -(dx * b.lane.x + dz * b.lane.z));
      speed = Math.max(speed, Math.hypot(dx, dz) / 0.05);
    }
    previous = b;
  }
  return { reverse, speed };
}

test("徒歩と車の内角。経路の中央が進むとき、視点が後退せず歩道・車線の同じ側を回る", () => {
  for (const sign of [1, -1]) {
    const p = route([[0, 48], [0, 0], [-72 * sign, 0]]);
    for (const d of [4.5, 3.33, 1.76]) {
      const values = offset(p, () => sign * d);
      const { reverse, speed } = scan(p, values, 48);
      assert.ok(reverse < 0.12, String(reverse));
      assert.ok(speed < 1.6, String(speed));
      const eye = frame(p, values, 48);
      assert.ok(Math.abs(eye.x * sign + d) < 0.3);
      assert.ok(Math.abs(eye.z - d) < 0.3);
    }
  }
});

test("外角で歩速の数倍に跳ねず、角の外側を通る", () => {
  const p = route([[0, 48], [0, 0], [72, 0]]);
  const values = offset(p, () => 4.5);
  const { speed, reverse } = scan(p, values, 48);
  assert.ok(speed < 1.65, String(speed));
  assert.equal(reverse, 0);
  const eye = frame(p, values, 48);
  assert.ok(eye.x < 0 && eye.z < 0);
  assert.ok(Math.abs(Math.hypot(eye.x, eye.z) - 4.5) < 0.18);
});

test("出発と到着、直線は元の視点。逆シークと区画の両側から同じ位置を復元する", () => {
  const p = route([[0, 48], [0, 0], [-72, 0]]);
  const a = offset(p, () => 4.5);
  for (const t of [0, 0.15, 0.8, 1]) assert.equal(viewerPoint(p, a, t), undefined);
  const at = m => frame(p, a, m);
  const first = at(48);
  const left = at(48 - 1e-6);
  at(112);
  const right = at(48 + 1e-6);
  assert.ok(Math.hypot(right.x - left.x, right.z - left.z) < 0.00001);
  at(1);
  assert.deepEqual(at(48), first);
  assert.deepEqual(at(48), first);
  assert.ok(Math.hypot(at(0).x + 4.5, at(0).z - 48) < 1e-9);
  assert.ok(Math.hypot(at(120).x + 72, at(120).z - 4.5) < 1e-9);
});

test("街区の遅延更新と車線変更を反映し、元の道路属性を書き換えない", () => {
  const p = route([[0, 48], [0, 0], [-72, 0]]);
  const a = offset(p, () => 4.5);
  const saved = a.array.slice();
  const first = viewerPoint(p, a, 0.4);
  assert.ok(first);
  assert.deepEqual(a.array, saved);
  a.array.fill(1.5);
  a.needsUpdate = true;
  const other = viewerPoint(p, a, 0.4);
  assert.notDeepEqual(first, other);
  assert.deepEqual(other, viewerPoint(p, offset(p, () => 1.5), 0.4));
  const data = new InterleavedBuffer(new Float32Array(Array.from(saved).flatMap(v => [v, 9])), 2);
  const b = new InterleavedBufferAttribute(data, 1, 0);
  assert.deepEqual(viewerPoint(p, b, 0.4), first);
  data.array.fill(1.5);
  data.needsUpdate = true;
  assert.deepEqual(viewerPoint(p, b, 0.4), other);
});

test("短い経路、未対応の標本、ゼロ接線は従来の位置を使う", () => {
  const short = route([[0, 4], [0, 0], [-4, 0]]);
  assert.equal(viewerPoint(short, offset(short, () => 3), 0.5), undefined);
  const p = route([[0, 48], [0, 0], [0, 48]]);
  const a = offset(p, () => 4);
  assert.equal(viewerPoint(p, a, 0.5), undefined);
  assert.equal(viewerPoint(p, new Float32BufferAttribute([1, 2, 3], 1), 0.5), undefined);
  assert.equal(viewerPoint(p, offset(p, () => NaN), 0.5), undefined);
});

test("歩道から細い道へ曲がるときも、その逆も、同じ角を引き返して映さない", () => {
  // A 6 m street joining a 2 m pedestrian path between width samples.
  const theta = 70 * Math.PI / 180;
  for (const sign of [-1, 1]) {
    const turn = 36 - sign * 0.65, reach = 72 - turn;
    const p = route([[0, turn], [0, 0], [-reach * Math.sin(theta), -reach * Math.cos(theta)]]);
    const values = offset(p, m => {
      const i = sign * (Math.round(m / 1.5) - 24);
      return i < -2 ? 3.83 : i === -2 ? 3.4 : i === -1 ? 3.38 :
        i === 0 ? 0.6 : i === 1 ? 0.43 : 0;
    });
    const { reverse, speed } = scan(p, values, turn);
    assert.ok(reverse < 0.06, String(reverse));
    assert.ok(speed < 1.6, String(speed));
  }
});
