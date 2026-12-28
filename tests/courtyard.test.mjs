import test from "node:test";
import assert from "node:assert/strict";
import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  Raycaster,
  Vector3,
} from "three";
import { gardenBed } from "../drive/setback.ts";
import tiles from "../drive/hana.json" with { type: "json" };

const base = { x: 8, z: 9, angle: 0, w: 9, clear: 4, seed: 257, home: true };
const query = {
  ground: () => 0,
  excluded: () => false,
  occupied: () => false,
  nearest: () => ({ d: 10, w: 4 }),
};
test("花ブロックは四辺で閉じ、正面・背面から光が通る", () => {
  for (const level of [0, 2]) {
    const positions = tiles[level],
      triangles = tiles[level + 1];
    assert.equal(positions.length, level ? 40 : 144);
    assert.equal(triangles.length, level ? 80 : 288);
    const count = new Map();
    for (const face of triangles) {
      assert.equal(new Set(face).size, 3);
      for (let i = 0; i < 3; i++) {
        const a = face[i],
          b = face[(i + 1) % 3];
        assert.ok(positions[a] && positions[b]);
        const key = a + "-" + b;
        assert.ok(!count.has(key));
        count.set(key, b + "-" + a);
      }
    }
    for (const key of count.values()) assert.ok(count.has(key));
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(positions.flat(), 3));
    g.setIndex(triangles.flat());
    const caster = new Raycaster(),
      block = new Mesh(g);
    for (const sign of [-1, 1]) {
      for (const x of [0, 181]) {
        caster.set(new Vector3(x, 7, 450 * sign), new Vector3(0, 0, -sign));
        const hits = caster.intersectObject(block);
        if (x) assert.equal(hits[0].distance, 450 - 62);
        else assert.equal(hits.length, 0);
      }
    }
  }
});
test("玄関中央2.5mと外壁の前後を確保。全方向で境界を一周する", () => {
  for (let i = 0; i < 24; i++)
    for (const [home, w] of [
      [true, 7.32],
      [true, 8.2],
      [true, 9],
      [false, 6],
    ]) {
      const angle = (i * Math.PI) / 12,
        C = Math.cos(angle),
        S = Math.sin(angle);
      const e = { ...base, home, w, angle, seed: 256 + i };
      const b = gardenBed(e, query, true);
      assert.ok(b);
      assert.equal(b.screen, home);
      const { corners } = b;
      let area = 0;
      for (let k = 0; k < 8; k += 2) {
        const x = corners[k] - e.x,
          z = corners[k + 1] - e.z;
        assert.ok(Math.abs(x * C - z * S) > 1.25);
        assert.ok(Math.abs(x * C - z * S) < e.w / 2 - 0.36);
        assert.ok(x * S + z * C > 1.49 && x * S + z * C < e.clear);
        area +=
          corners[k] * corners[(k + 3) % 8] -
          corners[(k + 2) % 8] * corners[k + 1];
      }
      assert.ok(Math.abs(area / 2 - b.length * (home ? 1.72 : 1.06)) < 1e-9);
      assert.deepEqual(b, gardenBed(e, query, true));
    }
});
test("別用途の敷地・勾配・通路・障害物を避け、ベッド上限と壁上限を独立させる", () => {
  const plan = (change) => gardenBed(base, { ...query, ...change }, true);
  assert.equal(plan({ excluded: () => true }), undefined);
  assert.equal(plan({ ground: (_x, z) => z * 0.2 }), undefined);
  assert.equal(plan({ nearest: () => ({ d: 4, w: 4 }) }), undefined);
  assert.equal(plan({ nearest: () => ({ d: 1.78, w: 2 }) }), undefined);
  assert.equal(
    plan({ nearest: () => ({ d: 10, w: 4, under: true }) }),
    undefined,
  );
  assert.equal(plan({ occupied: () => true }), undefined);
  assert.ok(plan({ occupied: (x) => x > base.x }).x < base.x);
  assert.ok(plan({ excluded: (x) => x > base.x + 2.75 }).x < base.x);
  for (const e of [{ x: 67 }, { w: 5.98 }, { clear: 2.7 }])
    assert.equal(gardenBed({ ...base, ...e }, query, true), undefined);
  assert.equal(gardenBed(base, query, false), undefined);
  assert.equal(gardenBed({ ...base, home: false }, query, true).screen, false);
});
