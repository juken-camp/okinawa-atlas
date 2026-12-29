import test from "node:test";
import assert from "node:assert/strict";
import { courses } from "../../scripts/roads/courses.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { armFacades } from "../../scripts/roads/arm-facades.mjs";

test("石垣の建物の間を抜ける幅3 mの脇道で、両壁と路端が重ならない", async () => {
  const c = courses.find((c) => c.id === "ishigaki");
  await inspectCourse(
    c,
    (ctx) => {
      const r = armFacades(ctx);
      assert.ok(r.checks > 9000);
      assert.equal(r.deep, 0, JSON.stringify(r.details));
      const g = ctx.scene.children.find(
        (o) => o.geometry?.attributes.carriage,
      ).geometry;
      const lane = g.userData.arms.find(
        ({ e }) =>
          e.a.x === -5551.6875 &&
          e.a.z === 3370.34375 &&
          e.b.x === -5552.140625,
      );
      assert.ok(lane);
      const {
        index,
        attributes: { carriage: w },
      } = g;
      for (let i = lane.first; i < lane.last; i++)
        assert.ok(Math.abs(w.getZ(index.getX(i)) - 1.5) < 0.001);
    },
    { trackArms: true },
  );
});

import { passage } from "../../drive/roads/side-location.ts";
import { branchMargins } from "../../drive/roads/facades.ts";
import { BRIDGE, UNPAVED, SIDEWALK } from "../../drive/street-profile.ts";

const lane = {
  metres: 43,
  width: 3,
  kind: 3,
  bits: 0,
  dx: 1,
  dz: 0,
  a: { x: 0, z: 0, links: [1, 2] },
  b: { x: 43 / 69, z: 0, links: [1, 2] },
};
const wall = (s, t, u, v = 0) => ({ s, t, u, v });

test("細街路を囲む両壁に沿って中心だけ寄せ、反対向きでも同じ場所で元に戻る", () => {
  const walls = [wall(12, 10, 2.56), wall(12, 10, -1.06)];
  const a = passage(lane, walls),
    b = passage(
      lane,
      walls.map(({ s, t, u, v }) => wall(43 - s, -t, -u, -v)),
    );
  assert.equal(a.trim, false);
  assert.equal(a.at(0), 0);
  assert.equal(a.at(43), 0);
  assert.equal(a.at(-0.4), 0);
  assert.ok(a.at(15) > 0.44 && a.at(15) < 1.05);
  for (let k = 0; k <= 430; k++) {
    const m = k / 10;
    assert.ok(Math.abs(a.at(m) + b.at(43 - m)) < 1e-9);
    assert.ok(Math.abs(a.at(m) - a.at(m - 0.1)) < 0.028);
  }
});

test("片壁、建物角だけの手掛かり、両側にぶれる軸は幅も中心も変えない", () => {
  for (const walls of [
    [wall(12, 10, -0.97)],
    [wall(12, 1, 2.56), wall(12, 1, -1.06)],
    [wall(12, 8, -1.06), wall(12, 8, 1.29)],
    [
      wall(12, 8, 2.56),
      wall(12, 8, -1.06),
      wall(27, 7, -2.56),
      wall(27, 7, 1.06),
    ],
  ])
    assert.equal(passage(lane, walls), undefined);
});

test("長い推定幅の路地は、片端の壁で反対側の区画まで狭めない", () => {
  const e = { ...lane, metres: 73, width: 5 };
  const near = wall(12, 12, 1.9);
  assert.equal(passage(e, [near]), undefined);
  assert.equal(passage(e, [near, wall(53, 10, -2.71)]), undefined);
  const a = passage(e, [near, wall(12, 12, -2.71)]);
  assert.ok(a.trim);
  assert.ok(a.at(18) > 0.6 && a.at(18) < 1);
  assert.equal(a.at(45), 0);
  assert.equal(a.at(73), 0);
});
test("建物の輪郭は走行中の道路や高架、幅の記録、歩道の指定を動かす根拠にしない", () => {
  const walls = [
    [
      12 / 69,
      1.06 / 69,
      22 / 69,
      1.06 / 69,
      12 / 69,
      -2.56 / 69,
      22 / 69,
      -2.56 / 69,
    ],
  ];
  for (const [a, active, expect] of [
    [lane, false, 1],
    [lane, true, 0],
    [{ ...lane, detail: { dm: 34 } }, false, 0],
    [{ ...lane, detail: { layer: 1 } }, false, 0],
    [{ ...lane, detail: { foot: true } }, false, 0],
    ...[BRIDGE, UNPAVED, SIDEWALK].map((bits) => [{ ...lane, bits }, false, 0]),
    [{ ...lane, kind: 1 }, false, 0],
    [{ ...lane, structure: {} }, false, 0],
  ]) {
    const f = new Map();
    branchMargins([a], active ? [{ link: a }] : [], walls, f);
    assert.equal(f.size, expect, JSON.stringify([a, active]));
  }
});
