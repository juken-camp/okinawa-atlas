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

import {
  landingRoutes,
  shoreRoutes,
} from "../../scripts/roads/shore-routes.mjs";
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

import { medianReport } from "../../scripts/roads/median-contact.mjs";
for (const [id, sites] of [
  ["shore-uruma-walk", [600, 615, 642]],
  ["shore-uruma-walk-rev", [1320, 1335]],
  ["shore-uruma-car-rev", [9210]],
  ["causeway-car", [3226]],
  ["causeway-walk-rev", [40]],
]) {
  test(
    id + " 経路が曲がっても、または終わっても反対車線まで中央帯の地盤が続く",
    async () => {
      const route = [
        ...shoreRoutes(),
        ...landingRoutes(),
        ...causewayRoutes(),
      ].find((c) => c.id === id);
      const result = await medianReport(route, sites);
      const message = JSON.stringify(result);
      assert.ok(result.n > 500 * sites.length, message);
      assert.equal(result.low, 0, message);
      assert.equal(result.high, 0, message);
    },
  );
}

import { pavedMedians } from "../../drive/roads/infill.ts";

test("2本の横断線と両車線の地上の接続がそろう時だけ開口を舗装", async () => {
  const c = {
    ...shoreRoutes().find((c) => c.id === "shore-uruma-walk"),
    metres: 615,
  };
  await inspectCourse(
    c,
    ({ scene }) => {
      const mesh = scene.children.find(
        (o) => o.geometry?.attributes?.carriage,
      ).geometry;
      const drawn = new Set(mesh.userData.arms.map((a) => a.e));
      const nodes = new Map();
      for (const e of drawn)
        for (const p of [e.a, e.b]) nodes.set(p.x * 128 + "," + p.z * 128, p);
      const spans = [
        { a: nodes.get("-4370,19068"), b: nodes.get("-4363,19087") },
        { a: nodes.get("-4422,19090"), b: nodes.get("-4414,19109") },
      ];
      assert.ok(spans.every((m) => m.a && m.b));
      const openings = (links, marks = spans) =>
        pavedMedians({ paint: { spans: marks } }, links);
      const live = openings(drawn);
      assert.equal(live.length, 1);
      assert.ok(live[0].length >= 10);
      // The continuous outer traces now reach a second pair of crossings.
      const east = [
        { a: nodes.get("-3814,18929"), b: nodes.get("-3813,18949") },
        { a: nodes.get("-3771,18926"), b: nodes.get("-3770,18946") },
      ];
      assert.ok(east.every((m) => m.a && m.b));
      const farther = openings(drawn, east);
      assert.equal(farther.length, 1);
      assert.equal(farther[0].length, 9);
      assert.equal(openings(drawn, east.slice(0, 1)).length, 0);
      assert.equal(openings(drawn, [...spans, ...east]).length, 2);
      assert.equal(mesh.userData.medianOpenings, 2);
      assert.equal(openings(drawn, spans.slice(1)).length, 0);
      const plain = [...drawn].filter((e) => e.fill);
      assert.equal(openings(new Set(plain)).length, 0);
      const lifted = [...drawn].map((e) =>
        e.fill ? e : { ...e, detail: { ...e.detail, layer: 1 } },
      );
      assert.equal(openings(new Set(lifted)).length, 0);
    },
    { trackArms: true },
  );
});

for (const [id, sites] of [
  ["shore-uruma-walk", [705, 850, 1387, 1470]],
  ["shore-uruma-car-rev", [9210]],
  ["causeway-car", [3080]],
  ["causeway-walk-rev", [2920]],
]) {
  test(id + " 盛土上の独立歩道と車道の間が陥没せず舗装を覆わない", async () => {
    const route = [
      ...shoreRoutes(),
      ...landingRoutes(),
      ...causewayRoutes(),
    ].find((c) => c.id === id);
    const result = await medianReport(route, sites, true);
    const message = JSON.stringify(result);
    assert.ok(result.n > 200 * sites.length, message);
    assert.ok(result.along > 20 * sites.length, message);
    assert.equal(result.ditch, 0, message);
    assert.equal(result.low, 0, message);
    assert.equal(result.high, 0, message);
  });
}
