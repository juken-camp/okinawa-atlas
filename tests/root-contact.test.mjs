import test from "node:test";
import assert from "node:assert/strict";
import { rootSite, paintRoots } from "../drive/root-contact.ts";

test("幹の接地は近景の樹木だけに限定し、経路との余白に収める", () => {
  for (const [x, z, h, gap] of [
    [0, 0, 1.9, 4],
    [0, 0, 9, 0.4],
    [-21, 0, 5, 5],
    [1, 23, 4, 1],
  ])
    assert.equal(rootSite(x, z, h, 111, gap), undefined);
  for (const gap of [0.5, 0.8, 1, 2, 9])
    for (const height of [2.5, 5, 9, 21]) {
      const site = rootSite(-0.9, 1.6, height, 9917, gap);
      assert.equal(site.x, -0.9);
      assert.equal(site.z, 1.6);
      assert.ok(site.radius > 0.24 && site.radius <= 0.84);
      assert.ok(1.3 * site.radius < gap);
    }
});

test("根元の陰影は表示ごとに動かず、駐車枠の描画状態を復元する", () => {
  function paint(sites) {
    const trace = [],
      stack = [];
    const state = {
      globalCompositeOperation: "source-over",
      fillStyle: "#fff",
    };
    const ctx = new Proxy(state, {
      get(t, key) {
        if (key in t) return t[key];
        return (...args) => {
          trace.push([key, ...args]);
          if (key === "save") stack.push({ ...t });
          if (key === "restore") Object.assign(t, stack.pop());
          if (key === "createRadialGradient") return { addColorStop() {} };
          if (key === "fill" || key === "fillRect")
            assert.equal(t.globalCompositeOperation, "destination-out");
        };
      },
    });
    paintRoots(ctx, sites);
    assert.equal(stack.length, 0);
    assert.deepEqual(state, {
      globalCompositeOperation: "source-over",
      fillStyle: "#fff",
    });
    return trace;
  }
  assert.deepEqual(paint([]), []);
  const a = rootSite(-4, 7, 6, 182, 8),
    b = { ...a, seed: 991 };
  const strokes = paint([a]);
  assert.deepEqual(strokes, paint([a]));
  assert.notDeepEqual(strokes, paint([b]));
  assert.deepEqual(
    strokes.find((t) => t[0] === "translate"),
    ["translate", -4, 7],
  );
});
