import { test } from "node:test";
import assert from "node:assert/strict";
import { centre as c, testPath } from "../../scripts/roads/model.mjs";
import { surfaceAt } from "../../scripts/roads/contact.mjs";
import { roadGeometry } from "../../drive/roads/ribbon.ts";
import { fitGrades } from "../../drive/roads/grades.ts";
import { streetGrid } from "../../drive/verge.ts";

function tunnel(side = 0) {
  const f = (m) => Math.round((c + m / 69) * 128);
  return {
    line: [
      [f(-36), f(side), 0],
      [f(36), f(side), 72],
    ],
    terrain: [null, null],
    rows: [[0, 0]],
  };
}
test("地形の表示後に縦断が届いた場合も、停車したまま山をくぐれる", () => {
  const elevation = (x, z) => Math.max(0, 0.22 - 0.44 * Math.abs(x - c));
  const g = roadGeometry(testPath, 90, false, elevation);
  const leg = { at: testPath, deck: g.userData.deck, t: 0.5, length: 90 };
  const grid = streetGrid(0, 0, c, c, elevation, leg);
  const surface = () => surfaceAt(grid, c, c)(0, 0);
  const before = surface();
  const initial = g.userData.deck(0.5);
  assert.ok(before > 3 && initial * 69 > before);
  fitGrades(g, 90, [], [tunnel(4)], elevation);
  assert.equal(g.userData.deck(0.5), initial, "地上の並走路を山の中に移さない");
  fitGrades(g, 90, [], [tunnel()], elevation);
  const after = surface(),
    road = leg.deck(0.5) * 69;
  assert.ok(road < 1);
  assert.ok(
    after < road && after > road - 0.2,
    JSON.stringify({ before, after, road }),
  );
  const previous = grid.attributes.position.version;
  fitGrades(g, 90, [], [tunnel()], elevation);
  assert.equal(grid.attributes.position.version, previous);
  grid.dispose();
  g.dispose();
});
