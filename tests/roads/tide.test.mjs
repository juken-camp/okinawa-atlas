import assert from "node:assert/strict";
import { test } from "node:test";
import { tide, orientShore } from "../../drive/roads/tide.ts";

// An acute convex headland. The closest foot lies on a shared endpoint,
// with opposite signs on the supporting lines. In these coordinates the
// vertex is (0,0). Flipping direction exchanges land and the water.
function bank(reverse, swap) {
  const e = (x, z, u, v) => ({ x, z, u, v, len: u * u + v * v });
  const edges = [e(-0.25, 0.125, 0.25, -0.125), e(0, 0, -0.0625, -0.0625)];
  if (reverse)
    for (let i = 0; i < 2; i++) {
      const { x, z, u, v } = edges[i];
      edges[i] = e(x + u, z + v, -u, -v);
    }
  if (swap) edges.reverse();
  const cells = new Map();
  for (const row of edges) {
    const key =
      Math.floor(row.x + 0.5 * row.u) * 65536 + Math.floor(row.z + 0.5 * row.v);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(row);
  }
  orientShore(cells);
  return tide(cells, new Set([0]));
}
for (const reverse of [true, false]) {
  test(
    reverse
      ? "入り江の先で陸を海と取り違えない"
      : "岬の先で海面に陸の筋が立ち上がらない",
    () => {
      for (const swap of [false, true]) {
        const s = bank(reverse, swap);
        for (const z of [-0.74, -0.6, -0.45, 0, 0.6, 1.5])
          assert.equal(
            s.amount(1, z),
            reverse ? 0 : 1,
            JSON.stringify({ reverse, swap, z }),
          );
      }
    },
  );
}

test("狭い水路の陸側の勾配を反対側の護岸まで持ち込まない", () => {
  const edge = (x, v) => ({ x, z: v > 0 ? 0 : 1, u: 0, v, len: 1 });
  const a = edge(0.15, -1),
    b = edge(0.85, 1);
  a.frontage = true;
  const rows = new Map([[0, [a, b]]]);
  const sea = tide(rows, new Set([0]));
  assert.equal(sea.amount(0.5, 0.5), 1);
  assert.equal(sea.amount(0.85, 0.5), 0);
  assert.equal(sea.amount(0.9, 0.5), 0);
  assert.ok(sea.amount(0.1, 0.5) > 0.9);
});
