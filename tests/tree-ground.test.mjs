import { test } from "node:test";
import assert from "node:assert/strict";
import { BufferGeometry, Float32BufferAttribute } from "three";
import { treeSite, treeSize } from "../drive/tree-ground.ts";

test("幹の最大幅を露出部に収め、推定した植え枡を誘導帯から離す", () => {
  for (const shape of ["leaf", "fig", "palm"]) {
    for (let i = 0; i < 17; i++) {
      const size =
        shape === "palm"
          ? 0.79 + 0.029 * i
          : (4.4 + 0.12 * (i % 9)) * (shape === "fig" ? 1.25 : 1.12);
      const q = treeSize(shape, size);
      assert.ok(q.w * 0.85 > q.radius && q.d * 0.85 > q.radius);
      assert.ok(q.setback - q.w > 0.89 && q.setback + q.w < 3.2);
    }
  }
});

function plane() {
  const g = new BufferGeometry(),
    p = [],
    f = [];
  for (let i = 0; i <= 30; i++) {
    for (const x of [-8.4, 8.4])
      p.push(x / 69, (0.07 * i + 0.015 * x) / 69, i / 69);
    const j = 2 * i;
    if (i) f.push(j - 2, j - 1, j, j, j - 1, j + 1);
  }
  g.setAttribute("position", new Float32BufferAttribute(p, 3));
  g.setIndex(f);
  return g;
}
const at = (g, side = 1, width = 6, clear = () => false) =>
  treeSite(
    g,
    15,
    30,
    0,
    15 / 69,
    side,
    0,
    side,
    width,
    1.05 / 69,
    treeSize("fig", 6.4),
    clear,
  );
test("植え枡を左右とも三角形の縦断・横断勾配に置き、段差は任意で参照", () => {
  const g = plane();
  g.userData.footLift = (_, x) => (x > 0 ? 0.13 : 0);
  for (const side of [-1, 1]) {
    const q = at(g, side);
    assert.ok(q);
    assert.ok(q.x * side > 0);
    assert.ok(Math.abs(q.slopeZ - 0.07) < 1e-6);
    assert.ok(Math.abs(q.slopeX - 0.015) < 1e-6);
    const y = 1.05 + 0.015 * q.x * 69 + (side === 1 ? 0.13 : 0);
    assert.ok(Math.abs(q.y * 69 - y) < 1e-6);
  }
});

test("狭い道・縁の干渉・交差点・大きな段差・足場未読込は植え枡を作らない", () => {
  const g = plane();
  assert.equal(at(g, -1, 3.9), undefined);
  assert.equal(
    at(g, 1, 6, (x, z) => z * 69 > 15.7 && x * 69 > 5),
    undefined,
  );
  g.userData.nearLane = (x, z) => z * 69 < 14.2;
  assert.equal(at(g), undefined);
  delete g.userData.nearLane;
  g.userData.footLift = (m) => (m > 15.5 ? 0.17 : 0);
  assert.equal(at(g), undefined);
  assert.equal(at(new BufferGeometry()), undefined);
});
