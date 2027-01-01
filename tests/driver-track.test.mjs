import test from "node:test";
import assert from "node:assert/strict";
import { Vector3, Float32BufferAttribute } from "three";
import { cameraPath, laneReach, wrap } from "../drive/journey-camera.ts";
import { viewerPoint } from "../drive/camera-track.ts";

function corner(angle = 0, side = 0) {
  const metres = 96, theta = angle * Math.PI / 180;
  const s = Math.sin(theta), c = Math.cos(theta);
  const points = [[0, 24], [0, 0], [-72 * s, -72 * c]].map(
    ([x, z]) => new Vector3(x / 69, 0, z / 69),
  );
  const path = { ...cameraPath(points), length: metres };
  const stripe = new Float32BufferAttribute(new Float32Array(66).fill(side), 1);
  const walk = { ...path };
  function sample(m, drive = true) {
    const t = m / metres, offset = stripe.getX(0) / 69;
    const v = path.at((m + laneReach) / metres)
      .sub(path.at((m - laneReach) / metres)).normalize();
    const p = path.at(t);
    const raw = { x: p.x + v.z * offset, z: p.z - v.x * offset };
    return drive
      ? viewerPoint(path, stripe, t, raw) ?? raw
      : viewerPoint(walk, stripe, t) ?? raw;
  }
  return { path, sample, stripe };
}
const distance = (p, q) => 69 * Math.hypot(q.x - p.x, q.z - p.z);

test("乗用車の水平移動は片側26cm以内で曲がる。角の左右と描画開始時刻に依存しない", () => {
  for (const angle of [-108, 108]) {
    const { sample } = corner(angle);
    const max = [0, 0];
    for (const phase of [0, 0.25, 0.5, 0.75]) {
      let previous, bearing;
      for (let i = -8; i <= 8; i++) {
        const m = 24 + (i + phase) * (30 / 3.6 / 30);
        const pair = [sample(m, false), sample(m)];
        assert.ok(distance(...pair) <= 0.26 + 1e-8);
        if (previous) {
          const next = pair.map((p, k) => Math.atan2(
            p.x - previous[k].x, p.z - previous[k].z,
          ));
          if (bearing) for (const k of [0, 1]) {
            max[k] = Math.max(max[k], Math.abs(wrap(next[k] - bearing[k])));
          }
          bearing = next;
        }
        previous = pair;
      }
    }
    assert.ok(max[1] < 0.8 * max[0], max.join(" → "));
  }
});

test("位置キャッシュの端、往復シーク、車線の再読込でも同じ位置を得る", () => {
  const { path, sample, stripe } = corner(89, 0.7);
  const p = sample(24);
  assert.ok(distance(p, sample(24 - 1e-6)) < 0.0001);
  assert.ok(distance(p, sample(24 + 1e-6)) < 0.0001);
  for (const m of [0, 95, 48, 0.1, 24, 96]) sample(m);
  assert.deepEqual(sample(24), p);
  stripe.array.fill(1.2);
  stripe.needsUpdate = true;
  const fresh = corner(89, 1.2);
  assert.deepEqual(sample(24), fresh.sample(24));
  assert.ok(distance(p, sample(24)) > 0.1);
  assert.equal(viewerPoint(path, stripe, 0, p), undefined);
  assert.equal(viewerPoint(path, stripe, 1, p), undefined);
  stripe.array.fill(NaN);
  stripe.needsUpdate = true;
  assert.equal(viewerPoint(path, stripe, 0.25, p), undefined);
});

test("一定幅の直線は平行移動せず、徒歩用のキャッシュと混ざらない", () => {
  const { path, stripe, sample } = corner(0, 1.3);
  for (const m of [0, 0.1, 24, 48, 69.4, 94.7, 96]) {
    const reference = sample(m, false);
    assert.ok(distance(reference, sample(m)) < 1e-7);
    assert.equal(viewerPoint(path, stripe, m / 96), undefined);
    assert.ok(distance(reference, sample(m)) < 1e-7);
  }
});

test("折り返しでは対向車線をまたいで平均せず、従来の位置を維持する", () => {
  for (const angle of [-179, -150, 150, 179]) {
    const { sample } = corner(angle, 1.25);
    for (let i = -20; i <= 20; i++) {
      const m = 24 + i / 10;
      assert.ok(distance(sample(m), sample(m, false)) < 1e-7);
    }
  }
});
