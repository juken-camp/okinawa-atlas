import { test } from "node:test";
import assert from "node:assert/strict";
import { waterDistance } from "../../scripts/roads/sea-measure.mjs";

test("汀線の斜辺への距離は線上の最近点で測る。方向の逆転は符号だけ変える", () => {
  const line = [[0, 0, 3, 4]];
  const reverse = [[3, 4, -3, -4]];
  for (const [x, z, d] of [
    [2.3, 1.4, -1],
    [0.7, 2.6, 1],
    [1.5, 2, 0],
  ]) {
    assert.ok(Math.abs(waterDistance(line, x, z) - d) < 1e-8);
    assert.ok(Math.abs(waterDistance(reverse, x, z) + d) < 1e-8);
  }
});
test("岬の先と入り江の奥を距離の同じ二辺の順序で反転させない", () => {
  const cape = [
    [0, 0, 0, 4],
    [0, 4, 2, 0],
    [2, 4, -2, -4],
  ];
  for (const edges of [cape, cape.slice().reverse()]) {
    assert.ok(waterDistance(edges, 1, 3) < 0);
    assert.ok(waterDistance(edges, -1, -2) > 0);
    assert.ok(waterDistance(edges, 0, -3) > 0);
    const bay = edges.map(([x, y, u, v]) => [x + u, y + v, -u, -v]);
    assert.ok(waterDistance(bay, -1, -2) < 0);
  }
});
