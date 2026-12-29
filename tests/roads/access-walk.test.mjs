import test from "node:test";
import assert from "node:assert/strict";
import { approaches } from "../../scripts/roads/access-walk.mjs";
import { accessRoutes } from "../../scripts/roads/shore-routes.mjs";

test("海中道路の進入路で横断歩道の両端まで歩道が続き、往路と復路で高さが揃う", async () => {
  const a = await approaches(accessRoutes()[0]),
    b = await approaches(accessRoutes()[1]);
  for (const q of [a, b]) {
    const info = JSON.stringify({ ...q, heights: undefined, pts: undefined });
    assert.ok(q.n > 1100, info);
    assert.ok(q.min > 3.2 && q.max < 3.8, info);
    assert.ok(q.slope < 1, info);
    assert.ok(q.again < 0.002, info);
    assert.equal(q.open, 0, info);
    assert.equal(q.cover, 0, info);
    assert.ok(q.jump < 0.055, info);
  }
  assert.equal(a.heights.length, b.heights.length);
  for (const [i, y] of a.heights.entries())
    assert.ok(Math.abs(y - b.heights[i]) < 0.005, "Height mismatch " + i);
});
