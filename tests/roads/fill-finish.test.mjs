import { test } from "node:test";
import assert from "node:assert/strict";
import "../../scripts/roads/model.mjs";
import { BufferGeometry, Float32BufferAttribute } from "three";
import { underfill } from "../../drive/roads/underfill.ts";
import {
  cutCoordinates,
  bankCoordinates,
  wallCoordinates,
} from "../../drive/roads/fill-finish.ts";
const { Details } = await import("../../drive/roads/details.ts");

test("高い支持面の縦横をメートルに保ち、行程の向きと描画原点に依存しない", () => {
  for (let i = 0; i < 360; i++) {
    const x = 217342.73,
      z = -8514.32,
      theta = (i * Math.PI) / 180;
    const a = [x, z],
      b = [x + 13 * Math.cos(theta), z + 13 * Math.sin(theta)];
    function project(points, ox, oz) {
      const uv = new Float32Array(12),
        vertices = [];
      for (const [X, Z] of points)
        for (const h of [14, 13.86, 1.4])
          vertices.push(X - 69 * ox, h, Z - 69 * oz);
      wallCoordinates(vertices, 0, ox, oz, uv);
      assert.ok(Math.abs(uv[0] - uv[6]) >= 13 * 0.98);
      assert.ok(Math.abs(uv[0] - uv[6]) <= 13.001);
      for (let k = 0; k < 6; k += 3) {
        assert.equal(uv[2 * k + 1], -512);
        assert.ok(Math.abs(uv[2 * k + 5] + 524.6) < 0.0001);
        assert.equal(uv[2 * k], uv[2 * k + 4]);
      }
      return uv;
    }
    const old = project([a, b], 3149, -123);
    const rev = project([b, a], 3151, -124);
    for (let k = 0; k < 12; k++)
      assert.ok(Math.abs(old[k] - rev[(k + 6) % 12]) < 0.0001, String(i));
  }
});

test("支持の高い外壁だけに仕上げを付け、地上の土台と上面や内部の対角線は保つ", () => {
  const g = new BufferGeometry();
  g.setAttribute(
    "position",
    new Float32BufferAttribute(
      [0, 20, 0, 6, 20, 0, 6, 20, 4, 0, 20, 4].map((v) => v / 69),
      3,
    ),
  );
  g.setIndex([0, 2, 1, 0, 3, 2]);
  g.userData.fillRanges = [0, 6];
  const render = (height) => {
    const b = new Details(0, 0);
    assert.equal(
      underfill(b, g, () => height / 69),
      2,
    );
    return b.bake();
  };
  const tall = render(9),
    low = render(19.4);
  const { uv } = tall.attributes;
  assert.deepEqual(tall.index.array, low.index.array);
  assert.equal(tall.index.count, 6 + 12 * 4);
  assert.equal(uv.count, 4 + 4 * 6);
  for (let i = 0; i < uv.count; i++) {
    assert.equal(low.attributes.uv.getY(i), 0);
    if (i < 4) assert.equal(uv.getY(i), 0);
    else assert.ok(uv.getY(i) <= -512);
  }
});
test("切土の路床は内外に同じ実寸を使い、端面も伸ばさない", () => {
  const p = [];
  for (const z of [0, 1.5, 3])
    for (const [x, h] of [
      [0, -1.32],
      [0, -0.018],
      [2.1, -0.018],
      [2.1, -1.32],
    ])
      p.push(x, h + 90, z);
  const uv = new Float32Array(24);
  cutCoordinates(p, [0, 12], 64, -312, uv);
  for (let i = 0; i < 12; i++) {
    const h = i % 4;
    assert.ok(
      Math.abs(uv[2 * i + 1] + 512 + (h === 0 || h === 3 ? 1.302 : 0)) < 0.0001,
    );
    if (i >= 4)
      assert.ok(Math.abs(Math.abs(uv[2 * i] - uv[2 * i - 8]) - 1.5) < 0.0001);
    if (h < 2) assert.ok(Math.abs(uv[2 * i] - uv[2 * i + 4] - 2.1) < 0.0001);
  }
});
test("橋台沿いで傾斜が垂直になっても法面に沿う実距離を保つ", () => {
  const p = [],
    uv = new Float32Array(3 * 3 * 2);
  for (const [x, d] of [
    [0, 0.08],
    [6, 3.2],
    [12, 9],
  ]) {
    for (const [dy, dz] of [
      [0.16, -0.08],
      [6, 0.44 * d],
      [17.3, d],
    ])
      p.push(x, 75 - dy, dz);
  }
  bankCoordinates(p, 0, 9, uv);
  for (let i = 0; i < 9; i++) {
    assert.equal(uv[i * 2], 6 * Math.floor(i / 3));
    const v = uv[2 * i + 1];
    assert.ok(v > 0.02 && v < 0.46);
    if (i % 3 === 0) assert.ok(Math.abs(v - 0.1) < 1e-6);
    else
      assert.ok(
        Math.abs(
          (v - uv[i * 2 - 1]) * 64 -
            Math.hypot(
              p[3 * i + 1] - p[3 * i - 2],
              p[3 * i + 2] - p[3 * i - 1],
            ),
        ) < 1e-5,
      );
  }
});
