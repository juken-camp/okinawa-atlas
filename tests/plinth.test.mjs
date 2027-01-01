import { test } from "node:test";
import assert from "node:assert/strict";
import { skirt } from "../drive/plinth.ts";
import { paintAprons } from "../drive/plinth.ts";

test("建物の基礎に沿い、角度・辺の向きを反転しても外側にだけ仕上げる", () => {
  const door = { x: 3, z: 4 };
  const f = skirt({ x: 0, y: 0 }, { x: 6, y: 8 }, 1, 1, true, false, door);
  const b = skirt({ x: 6, y: 8 }, { x: 0, y: 0 }, -1, 1, true, false, door);
  assert.equal(f.length, 10);
  assert.equal(f.door, 5);
  assert.equal(b.door, 5);
  assert.deepEqual([b.nx, b.nz], [f.nx, f.nz]);
  assert.ok(f.nx > 0 && f.nz < 0);
  assert.equal(f.ux * f.nx + f.uz * f.nz, 0);
  assert.ok(!skirt({ x: 0, y: 0 }, { x: 0, y: 0 }, 1, 0, true, false));
  assert.ok(!skirt({ x: 0, y: 0 }, { x: 129, y: 0 }, 1, 0, true, false));
  assert.ok(!skirt({ x: 42, y: 40 }, { x: 42, y: -40 }, 1, 0, true, false));
  assert.equal(
    skirt({ x: 0, y: 0 }, { x: 5, y: 0 }, 1, 1, false, true, door).door,
    undefined,
  );
});

test("区画中心を移しても長い外壁の継ぎ目と玄関位置は建物に固定する", () => {
  const plans = [];
  for (const [x, z] of [
    [0, 0],
    [10, -8],
    [-12, 12],
  ]) {
    const q = skirt(
      { x: -54 - x, y: 2 - z },
      { x: 45 - x, y: 2 - z },
      -1,
      932,
      true,
      true,
      { x: 1 - x, z: 2 - z },
    );
    assert.equal(q.length, 99);
    assert.equal(q.door, 55);
    const pieces = [];
    const noop = () => {};
    const ctx = {
      save: noop,
      restore: noop,
      transform: noop,
      fillRect(u, v, w, h) {
        if (Math.abs(u + q.x + x) <= 12)
          pieces.push([
            Math.round((u + q.x + x) * 1e5),
            v,
            w,
            h,
            this.fillStyle,
          ]);
      },
    };
    paintAprons(ctx, [q], [], x, z, false);
    assert.ok(pieces.length > 9 && pieces.length < 40);
    plans.push(pieces);
  }
  assert.deepEqual(plans[0], plans[1]);
  assert.deepEqual(plans[1], plans[2]);
});
