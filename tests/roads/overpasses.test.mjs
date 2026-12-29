import { test } from "node:test";
import assert from "node:assert/strict";
import { gradeRoutes } from "../../scripts/roads/grade-routes.mjs";
import { checkLevels } from "../../scripts/roads/level-check.mjs";
import { routeSpace } from "../../scripts/roads/route-space.mjs";
import { tunnelRoutes } from "../../scripts/roads/tunnel-routes.mjs";
const pins = gradeRoutes();
for (const name of [
  "kochi-top-car",
  "kochi-base-car",
  "hill-top-walk",
  "town-base-car",
  "island-base-walk",
  "farm-top-car",
  "river-base-walk-rev",
]) {
  test(name + " 別の高さを通る橋とその下の道を同じ地表に載せない", async () => {
    const c = pins.find((p) => p.id === "deck-" + name);
    const r = await checkLevels(c);
    assert.equal(r.samples, 9);
    assert.ok(r.gap > 5.2, JSON.stringify(r));
    assert.ok(r.buried < 0.02, JSON.stringify(r));
  });
}
test("幸地川橋へ続くトンネルの取付区間に下の道路が突き出さない", async () => {
  const c = tunnelRoutes().find((p) => p.id === "pass-okita-car");
  const r = await routeSpace(c, 1940, 2030, true);
  assert.ok(r.n >= 180);
  assert.equal(r.hits, 0, JSON.stringify(r.contacts));
});

import { inspectCourse } from "../../scripts/roads/geometry.mjs";
test("橋の下の光は同じ地図位置で弱まり、坑道フラグや橋上には移らない", async () => {
  for (const id of ["deck-kochi-base-car", "deck-kochi-top-car"]) {
    const c = pins.find((p) => p.id === id);
    await inspectCourse(c, async ({ g, t, length, update }) => {
      await update(t);
      const v = g.attributes.cover;
      const i = Math.round(t * (v.count / 2 - 1));
      const j = Math.round((31 * (v.count / 2 - 1)) / length);
      const level = () => v.getY(2 * i);
      assert.equal(g.userData.under[i], 0);
      assert.equal(v.getX(2 * i), 0);
      if (c.upper) {
        assert.equal(level(), 0);
        return;
      }
      assert.ok(level() > 0.5);
      assert.equal(v.getY(2 * (i - j)), 0);
      const first = level();
      await update(0);
      await update(1);
      await update(t);
      assert.equal(level(), first);
    });
  }
});

import { courses } from "../../scripts/roads/courses.mjs";
import { approachHeights } from "../../scripts/roads/road-ends.mjs";
import { clearance } from "../../drive/roads/clearance.ts";
import { BRIDGE } from "../../drive/street-profile.ts";
import { network } from "../../drive/roads/network.ts";

test("糸満の折返しは下道の先を海面下へ落とさず、高架へ上がる", async () => {
  const c = courses.find((c) => c.id === "itoman");
  await inspectCourse(c, async (ctx) => {
    const { g, length, update } = ctx;
    const deck = (m) => g.userData.deck(m / length) * 69;
    await update(0);
    const first = deck(465);
    const rows = approachHeights(ctx, 0, 80, true);
    assert.ok(rows.length > 50);
    assert.ok(
      Math.min(...rows.map((r) => r[1])) > 0,
      "approach is under the sea",
    );
    for (let i = 1; i < rows.length; i++)
      assert.ok(Math.abs(rows[i][1] - rows[i - 1][1]) < 0.15);
    assert.ok(first > deck(0) + 5.2);
    await update(465 / length);
    await update(1);
    await update(0);
    assert.ok(Math.abs(first - deck(465)) < 0.02);
    for (let i = 0; i < 800; i++)
      assert.ok(Math.abs(deck(i + 1) - deck(i)) <= 0.146);
  });
});
test("上下どちらの経路を選んでも高架は地面より上を通る", async () => {
  for (const id of ["hill", "town", "farm", "island"]) {
    const read = (level) =>
      checkLevels(
        pins.find((p) => p.id === "deck-" + id + "-" + level + "-car"),
      );
    const a = await read("top"),
      b = await read("base");
    assert.ok(
      Math.abs(a.active - b.active - b.mid) < 0.55,
      JSON.stringify([a, b]),
    );
    assert.ok(a.active - a.ground > 5.2, id);
  }
});
test("高架の下に幹がなくても樹冠が桁に届く植生は避ける", () => {
  const graph = (bits) => network([[6, -1, 0, 1, 0, bits]]);
  const near = (bits) => clearance([], false, graph(bits).nearLane);
  // A tall canopy extends much farther than the shared root radius.
  assert.equal(near(0)(0, 5.7 / 69, 1.45), false);
  assert.equal(near(BRIDGE)(0, 5.7 / 69, 1.45), true);
  assert.equal(near(BRIDGE)(0, 5.7 / 69, 0.5), false);
});

import { outsideGrades } from "../../scripts/roads/end-slopes.mjs";
test("糸満の並行する高架三本が斜めに地表まで垂れ下がらない", async () => {
  const c = courses.find((c) => c.id === "itoman");
  await inspectCourse(c, async (ctx) => {
    const r = outsideGrades(ctx, 0);
    assert.ok(r.n > 100);
    assert.ok(r.peak <= 21, JSON.stringify(r));
  });
});

test("複数の交差道路を越える同一の高架が交点間で路面へ降りない", async () => {
  const c = courses.find((c) => c.id === "itoman");
  await inspectCourse(
    { ...c, metres: 611 },
    async ({ g, length, height, at, update }) => {
      const deck = (m) => g.userData.deck(m / length) * 69;
      const station = (m) =>
        Math.round((m * (g.attributes.position.count / 2 - 1)) / length);
      const minimum = () => {
        let gap = Infinity;
        for (let m = 450; m < 930; m += 1) {
          assert.ok(
            g.userData.tags[station(m)] & BRIDGE,
            "missing bridge at " + m,
          );
          const p = at(m / length);
          gap = Math.min(gap, deck(m) - height(p.x, p.z) * 69);
        }
        return gap;
      };
      const first = minimum();
      assert.ok(first > 5.2, "clearance " + first);
      await update(1);
      await update(0);
      await update(611 / length);
      assert.ok(Math.abs(minimum() - first) < 0.04);
    },
  );
});

import { throughRoutes } from "../../scripts/roads/tunnel-routes.mjs";
test("実際に合流する高架の防護壁が車線に食い込まない", async () => {
  const c = pins.find((p) => p.id === "deck-slope-top-car");
  const r = await routeSpace(c);
  assert.equal(r.hits, 0, JSON.stringify(r.contacts));
});
test("名護の高架に接する坑口の勾配が急に折れない", async () => {
  const c = throughRoutes().find((p) => p.id === "nago-east-car");
  await inspectCourse(c, async ({ g, length, update }) => {
    const n = g.attributes.position.count / 2 - 1;
    const y = (i) => g.userData.deck(i / n) * 69;
    for (let i = 0; i <= 12; i++) await update(i / 12);
    let slope = 0,
      delta = 0,
      peak = 0;
    for (let i = 1; i <= n; i++) {
      const prev = slope;
      slope = ((y(i) - y(i - 1)) * n) / length;
      if (i > 1) delta = Math.max(delta, Math.abs(slope - prev));
      peak = Math.max(peak, Math.abs(slope));
    }
    assert.ok(delta <= 0.05, "delta " + delta);
    assert.ok(peak < 0.1451, "peak " + peak);
  });
});

import { overlaps } from "../../scripts/roads/overlap.mjs";
for (const id of ["slope-top-car"]) {
  test(id + " 合流相手の白線が案内線より上に飛び出さない", async () => {
    const c = pins.find((p) => p.id === "deck-" + id);
    const s = await inspectCourse(c, (ctx) => overlaps(ctx));
    assert.ok(s.n > 4000);
    assert.equal(s.guide, 0, JSON.stringify(s));
    assert.equal(s.over, 0, JSON.stringify(s));
  });
}
