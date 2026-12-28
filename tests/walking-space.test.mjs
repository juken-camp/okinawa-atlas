import { test } from "node:test";
import assert from "node:assert/strict";
import { BufferGeometry, Float32BufferAttribute, Group } from "three";
import { eyeCorrection, walkLift, localFloor } from "../drive/walk-height.ts";
import { localBarriers, walkStep } from "../drive/walking-space.ts";
const metre = 69;
const close = (a, b, epsilon = 1e-5) =>
  assert.ok(
    Math.abs(a - b) < epsilon,
    "∆" + Math.abs(a - b) + " at " + a + "/" + b,
  );

function ramp() {
  const g = new BufferGeometry(),
    v = [],
    i = [];
  for (let k = 0; k <= 20; k++) {
    const d = k * 1.5,
      h = 3 + d * 0.1;
    for (const x of [-8.4, 8.4]) v.push(x / metre, h / metre, d / metre);
    const a = k * 2;
    if (k) i.push(a - 2, a - 1, a, a, a - 1, a + 1);
  }
  g.setAttribute("position", new Float32BufferAttribute(v, 3));
  g.setIndex(i);
  return g;
}
test("散策の目線は1.5m刻みの坂でも連続。進行方向と逆向き、路上と路外の境界を確認", () => {
  const g = ramp();
  for (let sign of [-1, 1]) {
    let prev;
    for (let j = -70; j <= 70; j++) {
      const z = 15 + sign * j * 0.1;
      const h =
        metre * localFloor(g, 30, 0.5, 2 / metre, z / metre, 4.5 / metre, 0);
      close(h, 3 + z * 0.1);
      if (prev != null) close(h - prev, 0.01 * sign);
      prev = h;
    }
  }
  close(
    metre *
      localFloor(g, 30, 0.5, 35 / metre, 15 / metre, 4.5 / metre, 1 / metre),
    1,
  );
  assert.equal(localFloor(new BufferGeometry(), 0, 0, 0, 0, 2, 3), 2);
});
test("歩道高は左正・実際の距離m。任意の取得関数がない時、範囲外、再読込、シークに残らない", () => {
  const g = ramp();
  const at = (x, z) =>
    eyeCorrection(
      g,
      30,
      z / 30,
      x,
      x / metre,
      z / metre,
      (3 + z * 0.1) / metre,
    );
  close(at(3.7, 15), 0);
  const seen = [];
  g.userData.footLift = (m, left) => {
    assert.ok(m >= 0 && m <= 30);
    seen.push([m, left]);
    return left >= 3.3 && left <= 4 && m > 7 ? 0.05 : 0;
  };
  close(at(3.7, 15), 0.05);
  close(
    metre * localFloor(g, 30, 0.25, 3.7 / metre, 15 / metre, 3.75 / metre, 0),
    4.55,
  );
  close(
    metre * localFloor(g, 30, 0.25, -3.7 / metre, 15 / metre, 3.75 / metre, 0),
    4.5,
  );
  close(at(3.7, 0), 0);
  close(at(3.7, 30), 0.05);
  assert.ok(
    seen.some(
      ([m, x]) => Math.abs(m - 15) < 0.001 && Math.abs(x - 3.7) < 0.001,
    ),
  );
  close(walkLift(g, 7.1, 3.7), 0.05);
  assert.ok(at(3.7, 7.1) < 0.05 && at(3.7, 7.1) > 0);
  close(at(3.7, 2), 0);
  g.userData.footLift = () => 0.12;
  close(at(3.7, 15), 0.12);
  for (let unsafe of [Infinity, -1, NaN, undefined, 1.4]) {
    g.userData.footLift = () => unsafe;
    close(at(3.7, 15), 0);
  }
  delete g.userData.footLift;
  close(at(3.7, 15), 0);
});
test("通り抜け防止と壁沿いの移動。角・幹・散策範囲・後で読み込んだ構造物からの離脱", () => {
  const scene = new Group(),
    wall = new Group();
  scene.add(wall);
  wall.userData.walkWalls = [1, -5, 1, 5, 55, 1, 55, 5, 0, 2, 0, 2].map(
    (v) => v / metre,
  );
  const walls = localBarriers(scene, 0, 0);
  assert.equal(walls.length, 2);
  const a = walkStep(walls, 0, 0, 3, 0);
  close(a.x, 0.57);
  assert.ok(a.blocked);
  const b = walkStep(walls, 0, 0, 2, -3);
  close(b.x, 0.57);
  close(b.z, -3);
  assert.ok(b.path < Math.hypot(2, 3));
  close(walkStep(walls, 0, 0, 0, 3).z, 1.57);
  const corner = walkStep([...walls, [-2, -1, 5, 0]], 0, 0, 4, -2);
  close(corner.x, 0.57);
  close(corner.z, -0.57);
  const out = walkStep(walls, 0.82, 0, -0.6, 0);
  close(out.x, 0.22);
  const edge = walkStep([], 0, 34.9, 0, 0.75);
  assert.ok(edge.edge && edge.z <= 35.000001);
  const still = walkStep([], 0, 35, 0, 0);
  assert.equal(still.path, 0);
  wall.visible = false;
  assert.deepEqual(localBarriers(scene, 0, 0), []);
});
test("身体の半径に対する繰り返し判定が角で加速やすり抜けを生まない", () => {
  const walls = [
    [-2, -1.5, 5, 0],
    [2, -3, 0, 6],
    [-0.4, 2, 0, 0],
  ];
  let seed = 51754;
  const dice = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5;
  let x = 0,
    z = 0;
  for (let i = 0; i < 7000; i++) {
    const dx = dice() * 0.86 - x * 0.06,
      dz = dice() * 0.86 - z * 0.06;
    const next = walkStep(walls, x, z, dx, dz);
    assert.ok(next.path <= Math.hypot(dx, dz) + 1e-5);
    x = next.x;
    z = next.z;
    for (const [a, b, c, d] of walls) {
      const t = Math.max(
        0,
        Math.min(1, ((x - a) * c + (z - b) * d) / (c * c + d * d || 1)),
      );
      assert.ok(Math.hypot(x - a - t * c, z - b - t * d) >= 0.42998);
    }
  }
});
