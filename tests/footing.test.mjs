import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as T from "three";
import { supportSurface, stand, stridePose } from "../drive/footing.ts";
import { pedestrians } from "../drive/pedestrians.ts";

function platform(grade = 0.12) {
  const g = new T.BufferGeometry();
  // Local metres. The far edge is offset to exercise interpolation on a bend.
  const points = [
    [-4, 0],
    [4, 0],
    [-3, 2],
    [5, 1.7],
    [-2, 4],
    [6, 3.5],
  ];
  g.setAttribute(
    "position",
    new T.Float32BufferAttribute(
      points.flatMap(([x, z]) =>
        [x, 2 + 0.01 * x + grade * z, z].map((a) => a / 69),
      ),
      3,
    ),
  );
  g.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5]);
  return g;
}
test("支持面は足元の三角形から取得し、高架・範囲外・急壁を足場にしない", () => {
  const g = platform(),
    left = supportSurface(g, 0.5, -2, 1.4, 2.18, 69);
  assert.ok(Math.abs(left.y - 2.148) < 0.00001);
  assert.ok(Math.abs(left.slopeX - 0.01) < 1e-6);
  assert.ok(Math.abs(left.slopeZ - 0.12) < 1e-6);
  assert.equal(supportSurface(g, 0.5, -2, 1.4, -2, 69), undefined);
  assert.equal(supportSurface(g, 0.5, -5, 1.4, 2.15, 69), undefined);
  assert.equal(supportSurface(platform(0.45), 0.5, 0, 1, 2.45, 69), undefined);
  assert.equal(
    supportSurface(new T.BufferGeometry(), 0.5, 0, 2, 0, 69),
    undefined,
  );
  const m = new T.Matrix4()
    .makeRotationY(2.12)
    .scale(new T.Vector3(0.98, 1.02, 1.01))
    .setPosition(-2, left.y, 1.4);
  stand(m, left.slopeX, left.slopeZ);
  const world = (x, y, z) => new T.Vector3(x, y, z).applyMatrix4(m);
  const foot = world(0.13, 0, 0.22),
    top = world(0.13, 1.76, 0.22);
  assert.ok(Math.abs(foot.y - (2 + foot.x * 0.01 + foot.z * 0.12)) < 1e-6);
  assert.ok(Math.abs(foot.x - top.x) + Math.abs(foot.z - top.z) < 0.00001);
});

test("かかと着地、つま先で蹴り出し、遊脚期のクリアランスと周期境界の連続性", () => {
  assert.ok(stridePose(0).roll > 0);
  assert.equal(stridePose(0.25).roll, 0);
  assert.ok(stridePose(0.5).roll < 0);
  assert.ok(stridePose(0.75).lift > 0.05);
  for (const key of ["roll", "lift", "z"])
    assert.ok(Math.abs(stridePose(1)[key] - stridePose(0)[key]) < 1e-8);
  for (let i = 0; i < 100; i++) {
    const q = i / 100;
    assert.equal(
      Math.min(stridePose(q).lift, stridePose((q + 0.5) % 1).lift),
      0,
    );
  }
});

test("MakeHuman 4体とも片足の靴底が接地し、両足の影が同じ傾きを持つ", () => {
  const group = new T.Group();
  const body = Uint8Array.from(
    gunzipSync(readFileSync("public/kokusai/walkers.bin")),
  ).buffer;
  const draw = pedestrians(
    group,
    () => 0,
    () => 0,
    () => false,
    new T.MeshBasicMaterial(),
    { body, shadows: [] },
    Array.from({ length: 4 }, () => new T.Texture()),
  );
  const previous = globalThis.innerWidth;
  try {
    globalThis.innerWidth = 390;
    const n = draw(90, 1.9, (s, side, dir) => ({
      x: side,
      y: 2 + side * 0.02 + s * 0.09,
      z: -s,
      yaw: dir > 0 ? Math.PI : 0,
      slopeX: 0.02,
      slopeZ: -0.09,
    }));
    assert.ok(n > 4);
    const feet = group.children.at(-1);
    assert.equal(feet.count, 3 * n);
    for (let i = 0; i < feet.count; i++) {
      const m = new T.Matrix4();
      feet.getMatrixAt(i, m);
      for (const p of [
        new T.Vector3(-0.1, 0, 0.14),
        new T.Vector3(0.1, 0, -0.14),
      ]) {
        p.applyMatrix4(m);
        const h = p.y - (2 + p.x * 0.02 - p.z * 0.09);
        assert.ok(h > 0.001 && h < 0.01);
      }
    }
  } finally {
    if (previous == null) delete globalThis.innerWidth;
    else globalThis.innerWidth = previous;
  }
  for (const mesh of group.children.slice(0, 4)) {
    const pos = mesh.geometry.attributes.position;
    const poses = mesh.geometry.morphAttributes.position;
    for (let f = 0; f < poses.length; f++) {
      for (let t = 0; t < 1; t += 0.125) {
        const a = poses[f],
          b = poses[(f + 1) % poses.length];
        let low = Infinity;
        for (let j = 0; j < pos.count; j++)
          if (pos.getY(j) < 0.055)
            low = Math.min(low, T.MathUtils.lerp(a.getY(j), b.getY(j), t));
        assert.ok(low >= -1e-5 && low < 0.006, "support error " + low);
      }
    }
  }
});

import { shadowBudget, shadowResolution } from "../drive/shadow-budget.ts";

test("開始時は通常解像度の影を使い、余力が続いた後か静止中だけ精細にする", () => {
  const small = shadowBudget(true);
  assert.equal(small(300, false, false, 0), 512);
  assert.equal(small(400, false, true, 0), 512);
  assert.equal(small(900, true, true, 0), 512);
  for (let t = 916; t < 2400; t += 16)
    assert.equal(small(t, true, true, 0), 512);
  let width = 0;
  for (let t = 2404; t < 3100; t += 16) width = small(t, true, true, 0);
  assert.equal(width, 768);
  for (let t = 3140; t < 3440; t += 46) width = small(t, true, true, 0);
  assert.equal(width, 512);
  for (let t = 3440; t < 5800; t += 16)
    assert.equal(small(t, true, true, 0), 512);
  assert.equal(small(5900, true, false, 0), 1024);
  assert.equal(small(6300, true, true, 1), 512);
  assert.equal(shadowBudget(false)(200, true, false, 2), 2048);
});

test("描画済みの影を指定解像度に合わせてテクセル単位のバイアスを保つ", () => {
  const sun = new T.DirectionalLight();
  sun.shadow.mapSize.setScalar(512);
  sun.shadow.bias = -0.00018;
  sun.shadow.normalBias = 0.00067;
  const rt = (sun.shadow.map = new T.WebGLRenderTarget(512, 512));
  let alloc = 0;
  rt.addEventListener("dispose", () => alloc++);
  for (let i = 0; i < 30; i++) shadowResolution(sun, 1024);
  assert.equal(rt.width, 1024);
  assert.equal(sun.shadow.mapSize.x, 1024);
  assert.equal(alloc, 1);
  assert.equal(sun.shadow.bias, -0.00009);
  shadowResolution(sun, 512);
  assert.equal(sun.shadow.normalBias, 0.00067);
  assert.equal(sun.shadow.bias, -0.00018);
  assert.equal(alloc, 2);
  rt.dispose();
});
