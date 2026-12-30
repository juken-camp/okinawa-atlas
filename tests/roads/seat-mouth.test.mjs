import { test } from "node:test";
import assert from "node:assert/strict";
import { seatMouths } from "../../drive/roads/seat-mouth.ts";
import { FREE, FIXED, STRUCTURE } from "../../drive/roads/branch-grades.ts";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { localSurfaces } from "../../scripts/roads/branch-contact.mjs";
import { approachRoutes } from "../../scripts/roads/approach-routes.mjs";

function corner({ change, reverse = false } = {}) {
  const p = [],
    ids = [],
    pairs = [];
  const state = [FIXED, FIXED, FIXED, FREE, ...Array(6).fill(FREE)];
  const cells = new Map([
    [0, [0, 6]],
    [8, [18, 24]],
  ]);
  const map = Int32Array.from(state, (_, i) => i);
  for (let i = 0; i < 10; i++) {
    p.push(
      ((i % 2) * 3) / 69,
      (-(i % 2) * 0.42) / 69,
      (Math.floor(i / 2) * 5.6) / 69,
    );
    if (i % 2 === 0 && i > 0) {
      pairs.push(i - 2, i);
      ids.push(i - 2, i - 1, i, i, i - 1, i + 1);
    }
  }
  const y = Float64Array.from(
    [0, -0.42, 0, 0, -1.1, -1.1, -2.8, -2.8, -3.4, -3.4],
    (v) => v / 69,
  );
  if (reverse) {
    state.reverse();
    y.reverse();
    for (let i = 1; i < p.length; i += 3) p[i] = -0.42 / 69 - p[i];
    for (let i = 0; i < ids.length; i++) ids[i] = 9 - ids[i];
    ids.reverse();
  }
  change?.({ p, state, cells, map, y });
  const before = y.slice();
  seatMouths(p, ids, state, pairs, cells, map, y);
  if (reverse) {
    before.reverse();
    y.reverse();
  }
  return { before, y };
}

test("片側だけ外れた狭い枝道の口を戻し、奥の交差点は両端とも動かさない", () => {
  for (const reverse of [false, true]) {
    const { before, y } = corner({ reverse });
    assert.deepEqual(y.slice(0, 3), before.slice(0, 3));
    assert.deepEqual(y.slice(6), before.slice(6));
    assert.ok(Math.abs(y[3] * 69 + 0.42) < 1e-6);
    assert.ok(y.every((v, i) => v <= before[i]));
  }
});
test("別層・結合済み・分割済み・勾配悪化・過大な移動や盛土を許さない", () => {
  for (const change of [
    ({ state }) => (state[3] = STRUCTURE),
    ({ state }) => (state[8] = STRUCTURE),
    ({ map }) => (map[5] = 4),
    ({ cells }) => cells.delete(8),
    ({ cells }) => cells.set(0, [0, 9]),
    ({ y }) => {
      y[4] = -1.4 / 69;
      y[5] = -1.4 / 69;
    },
    ({ y }) => (y[3] = 0.4 / 69),
    ({ y }) => (y[5] = -1.9 / 69),
  ]) {
    const { before, y } = corner({ change });
    assert.deepEqual(y, before, String(change));
  }
});
test("急な取付けで狭い枝道が主路面の中央や車輪位置より上に出ない", async () => {
  const c = approachRoutes().find((q) => q.id === "approach-takuji");
  await inspectCourse(c, async (ctx) => {
    const m = 1250;
    await ctx.update(m / ctx.length);
    const { at, length } = ctx;
    const { p, route, visible, branches } = localSurfaces(ctx, m, 65);
    for (const q of [-0.8, -1.56, -2.2, -3, -4.335]) {
      let n = 0;
      for (let s = 1296; s <= 1300; s += 0.1) {
        const t = s / length;
        const v = at(t + 0.18 / length)
            .sub(at(t - 0.18 / length))
            .normalize(),
          u = at(t);
        const x = (u.x - p.x) * 69 + v.z * q,
          z = (u.z - p.z) * 69 - v.x * q;
        const h = route(x, z, visible),
          b = branches(x, z);
        if (h == null || b == null) continue;
        n++;
        assert.ok(
          b - h < 0.005 && b - h > -0.04,
          JSON.stringify({ s, q, b, h }),
        );
      }
      assert.ok(n >= 12, JSON.stringify({ q, n }));
    }
  });
});
