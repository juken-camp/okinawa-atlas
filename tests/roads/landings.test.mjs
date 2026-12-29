import assert from "node:assert/strict";
import { test } from "node:test";
import { landing } from "../../scripts/roads/landings.mjs";
import {
  landingRoutes,
  shoreRoutes,
} from "../../scripts/roads/shore-routes.mjs";

for (const reverse of landingRoutes()) {
  const c = shoreRoutes().find((s) => s.id + "-rev" === reverse.id);
  test(
    c.id + " 橋に入らない経路でも橋台まで路面が続き、床版と橋脚に載る",
    async () => {
      const a = await landing(c);
      const b = await landing(reverse);
      for (const r of [a, b]) {
        assert.ok(!r.missing, JSON.stringify(r));
        assert.ok(r.distance < 0.25);
        assert.ok(r.gap < 0.14, JSON.stringify(r));
        assert.ok(Math.abs(r.target - r.level) < 0.03);
        assert.equal(r.bearing.gaps, 0, JSON.stringify(r.bearing));
        assert.equal(r.bearing.n, 55);
        assert.ok(r.bearing.worst < 0.055, JSON.stringify(r.bearing));
        assert.ok(r.bearing.step < 0.021, JSON.stringify(r.bearing));
        assert.ok(r.piers >= 2);
        assert.ok(r.n >= 60);
        assert.equal(r.miss, 0);
        assert.equal(r.unsupported, 0, JSON.stringify(r));
        assert.equal(r.cover.checked, 5 * r.n);
        assert.equal(r.cover.covered, 0, JSON.stringify(r.cover));
        assert.ok(r.peakGrade < 14.51, JSON.stringify(r));
        assert.ok(r.fullGrade < 14.51, JSON.stringify(r));
        assert.ok(r.change <= 5, JSON.stringify(r));
      }
      assert.ok(Math.abs(a.level - b.level) < 0.01);
    },
  );
}

test("縦断勾配は上限内でも頂上や谷底で飛ばず両端は動かさない", async () => {
  const { cornerGrades } = await import("../../drive/roads/corner-grades.ts");
  const profile = [
    0, 0.06, 0.12, 0.18, 0.24, 0.3, 0.25, 0.2, 0.15, 0.1, 0.05, 0,
  ].map((h) => h / 69);
  const points = profile.flatMap((h, i) => [
    i / 69,
    h,
    -2 / 69,
    i / 69,
    h,
    2 / 69,
  ]);
  const result = cornerGrades(points, profile.slice(), 1);
  assert.equal(result[0], profile[0]);
  assert.equal(result.at(-1), profile.at(-1));
  for (let k = 1; k < result.length - 1; k++) {
    assert.ok(
      Math.abs((result[k - 1] - 2 * result[k] + result[k + 1]) * 6900) < 5,
    );
    assert.ok(Math.abs(result[k] - result[k - 1]) * 6900 <= 14.51);
  }
});

test("真上の橋や同じ丸め座標の別節点を経路端へつながない", async () => {
  const { BufferGeometry, Float32BufferAttribute } = await import("three");
  const { landingAt } = await import("../../drive/roads/landings.ts");
  const { network } = await import("../../drive/roads/network.ts");
  const span = {
    way: 42,
    section: [6, 0.5, 1, 1, 0],
    line: [
      [0, 0, 0],
      [128, 0, 69],
    ],
  };
  const bridge = [
    7,
    0,
    0,
    1,
    0,
    1,
    { start: 8, layer: 1 },
    { span, start: 0, end: 69 },
  ];
  const ground = [7, 0, 0, -1, 0, 0, { start: 8 }];
  const streets = network([bridge, ground]);
  function ribbon(dx, dz, offset = 0) {
    const g = new BufferGeometry(),
      xyz = [];
    for (let k = 0; k < 7; k++)
      for (const side of [-1, 1]) {
        xyz.push(
          (k * dx - side * 4 * dz) / 69,
          0,
          (k * dz + side * 4 * dx + offset) / 69,
        );
      }
    g.setAttribute("position", new Float32BufferAttribute(xyz, 3));
    return g;
  }
  const road = ribbon(-1, 0);
  assert.equal(landingAt(road, span, streets, 0, 1)?.m, 0);
  assert.equal(landingAt(road, span, streets, 1, 1), undefined);
  assert.equal(landingAt(road, span, network([bridge]), 0, 1), undefined);
  assert.equal(landingAt(ribbon(0, 1), span, streets, 0, 1), undefined);
  assert.equal(landingAt(ribbon(-1, 0, 1), span, streets, 0, 1), undefined);
  assert.equal(landingAt(ribbon(1, 0), span, streets, 0, 1), undefined);
  for (const item of [
    { start: 9 },
    { start: 8, layer: -1 },
    { start: 8, layer: 1 },
  ]) {
    const other = network([bridge, [...ground.slice(0, 6), item]]);
    assert.equal(landingAt(road, span, other, 0, 1), undefined);
  }
});

test("端面は五角形の歩道断面を含めて重複しない三角形で閉じる", async () => {
  const { Details } = await import("../../drive/roads/details.ts");
  for (const n of [3, 4, 5, 6, 8]) {
    const b = new Details(0, 0);
    b.cap(7, n);
    assert.equal(b.faces.length, 3 * (n - 2));
    assert.equal(new Set(b.faces).size, n);
    for (let i = 0; i < b.faces.length; i += 3)
      assert.equal(new Set(b.faces.slice(i, i + 3)).size, 3);
  }
});
