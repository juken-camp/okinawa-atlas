import assert from "node:assert/strict";
import { test } from "node:test";
import { openings } from "../../drive/roads/openings.ts";

function trace(xs, x, extras) {
  const end = { links: [], x: 0, z: 0 };
  const link = { a: end, b: end, kind: 5, bits: 0 };
  const samples = xs.map((u, i) => ({
    index: i + 42, x: u, z: 0, m: i, dx: 1, dz: 0,
    link, bits: 0, left: 0, right: 0, width: 6,
  }));
  const control = [-1, x, 0];
  const far = Array.from({ length: extras }, (_, i) => [-1, x + i + 20, 3]);
  const graph = {
    controls: [...far, control],
    paint: { byPoint: new Map([[control, { x }]]) },
  };
  const controls = new Map();
  const { crossings } = openings(
    graph, samples, () => assert.fail(), xs.length - 1, 1, new Set(), controls,
  );
  return { crossings, controls };
}

test("周辺の信号数が変わっても横断位置、等距離の優先順、終端を維持する", () => {
  for (const origin of [0, -5550]) {
    for (const n of [16, 17, 31, 32, 33, 48, 49, 67]) {
      const xs = Array.from({ length: n }, (_, j) => origin + j / 64);
      for (const j of [0, 15, n - 2, n - 1]) {
        const x = xs[j];
        const expected = trace(xs, x, 0);
        assert.equal(expected.crossings[0].m, j);
        assert.deepEqual(trace(xs, x, 15), expected);
        // A second traversal of the same line must keep the first hit.
        assert.deepEqual(trace(xs.concat(xs.toReversed()), x, 32), expected);
      }
    }
  }
});

test("投影範囲がちょうど境界に触れる始点を含み、境界外の始点を除く", () => {
  const xs = Array(17).fill(0);
  xs.push(0.12);
  for (const x of [0.06, 0.06 + Number.EPSILON]) {
    const expected = trace(xs, x, 0);
    assert.equal(expected.crossings.length, x === 0.06 ? 1 : 0);
    assert.deepEqual(trace(xs, x, 15), expected);
  }
});
