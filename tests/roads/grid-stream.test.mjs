import { test } from "node:test";
import assert from "node:assert/strict";
import { streetPatch, terrainNormals } from "../../drive/roads/grid.ts";

test("一方の岸だけを描画中に切り直しても、振り返った地形の法線を保つ", () => {
  // Two cells. The left one is split around a waterline vertex.
  const g = streetPatch(3, 2, 1, 6);
  const { position: p, normal: n } = g.attributes;
  const source = g.index;
  source.array.set([0, 3, 6, 3, 4, 6, 4, 1, 6, 1, 0, 6, 1, 4, 2, 4, 5, 2]);
  for (let i = 0; i < 6; i++) p.setXYZ(i, i % 3, i / 9, Math.floor(i / 3));
  p.setXYZ(6, 0.5, 0.9, 0.5);
  terrainNormals(g);

  // A host can retain the same capacity but pack the visible right cell
  // at the front. The unused suffix is stale and does not describe land.
  const stream = source.clone();
  stream.array.copyWithin(0, 12, 18);
  const before = stream.array.slice();
  g.setIndex(stream);
  g.setDrawRange(0, 6);
  p.setY(6, 0.05);
  terrainNormals(g);

  const all = g.clone();
  all.setIndex(source.clone());
  all.setDrawRange(0, source.count);
  all.computeVertexNormals();
  const expected = all.attributes.normal.array;
  for (let i = 0; i < n.array.length; i++)
    assert.ok(Math.abs(n.array[i] - expected[i]) < 1e-6, "component " + i);
  assert.equal(g.index, stream);
  assert.deepEqual(stream.array, before);
  assert.deepEqual(g.drawRange, { start: 0, count: 6 });
  all.dispose();
  g.dispose();
});
