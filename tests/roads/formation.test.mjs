import { test } from "node:test";
import assert from "node:assert/strict";
import { bankReport } from "../../scripts/roads/cross-bank.mjs";
import { causewayRoutes } from "../../scripts/roads/bridge-routes.mjs";

for (const c of causewayRoutes())
  test(c.id + " 盛土と両橋の端で反対側の車道も連続する", async () => {
    const r = await bankReport(c);
    const note = JSON.stringify(r);
    assert.ok(r.surveyed >= 3200, note);
    assert.equal(r.missing, 0, note);
    assert.ok(r.low > 3.4, note);
    assert.ok(r.peakGrade < 5.4, note);
    assert.equal(r.over, 0, note);
    assert.equal(r.tilted, 0, note);
  });

import { landingRoutes } from "../../scripts/roads/shore-routes.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
test("折り返した帰路で橋の端に投影された手前の点を平らにしない", async () => {
  const c = landingRoutes().find((v) => v.id === "shore-uruma-car-rev");
  await inspectCourse(c, async ({ g, length, update }) => {
    for (const t of [0, 0.3, 0.7, 0.9, 1, 0.7]) {
      await update(t);
    }
    const p = g.attributes.position,
      n = p.count / 2 - 1,
      step = length / n;
    let change = 0;
    for (let i = 2; i < n; i++) {
      const curve = p.getY(2 * i) + p.getY(2 * i - 4) - 2 * p.getY(2 * i - 2);
      change = Math.max(change, (6900 * Math.abs(curve)) / step);
    }
    assert.ok(g.userData.formations > 2000);
    assert.ok(change < 5, "隣接する区間の勾配差 " + change);
  });
});

import { floorReport } from "../../scripts/roads/branch-contact.mjs";
import { bankGrades } from "../../scripts/roads/banks.mjs";

for (const c of causewayRoutes().filter((c) => c.mode === "car")) {
  test(
    c.id + " 周辺道路の勾配と盛土の端。出入口を含めて穴を残さない",
    async () => {
      const floors = await floorReport(c);
      assert.ok(
        floors.bank.n > 800 && floors.turn.n > 10 && floors.other.n > 460,
        JSON.stringify(floors),
      );
      for (const sheet of [floors.bank, floors.turn, floors.other]) {
        assert.equal(sheet.open, 0, JSON.stringify(floors));
        assert.equal(sheet.cover, 0, JSON.stringify(floors));
      }
      const grades = await bankGrades(c);
      assert.equal(grades.over, 0, JSON.stringify(grades));
    },
  );
}
test("高低情報の配信失敗時は一般道の高さと車線を保ち、経路を変えない", async () => {
  const c = causewayRoutes()[0];
  const compare = (offline) =>
    inspectCourse(
      c,
      async ({ g, length }) => {
        const y = g.userData.deck(1200 / length) * 69;
        return [
          length,
          y,
          g.userData.formations ?? 0,
          g.attributes.position.count,
        ];
      },
      { offline },
    );
  const [l, y, a, n] = await compare([]);
  const [other, h, b, size] = await compare(["roads/b2/"]);
  assert.equal(l, other);
  assert.equal(n, size);
  assert.ok(y > 3.5 && a > 1600);
  assert.ok(h < 1 && b === 0);
});
