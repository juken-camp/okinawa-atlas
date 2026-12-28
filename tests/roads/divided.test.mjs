import test from "node:test";
import assert from "node:assert/strict";
import { runModel, segment, testPath } from "../../scripts/roads/model.mjs";
import { BRIDGE, ONE_WAY } from "../../drive/street-profile.ts";

// Eastward travel. Positive z = on the right. Two separate three-lane
// carriageways at ~13 m spacing as on a divided Okinawan highway.
const three = ONE_WAY | 96;
const a = segment(8, -45, 0, 45, 0, three);
const b = segment(8, 45, 13, -45, 13, three);
function sections(g) {
  return g.userData.dividers ?? [];
}
test("対向車道の隙間に限って中央帯を置き、歩く向きが変わっても位置を保つ", async () => {
  for (const sign of [1, -1])
    await runModel({
      rows: [a, b],
      walking: true,
      at: (t) => testPath(sign === 1 ? t : 1 - t),
      inspect: ({ scene, g }) => {
        const { paving, vergeM, roadWidth, offsetM } = g.attributes;
        const [near, far] = sign > 0 ? ["getX", "getY"] : ["getY", "getX"];
        assert.equal(paving[near](60), 0);
        assert.ok(paving[far](60) > 0);
        assert.ok(vergeM[near](60) < 0.85);
        assert.ok(sign * offsetM.getX(60) > 4.5);
        const mid = sections(g).find(([i]) => i === 30);
        assert.ok(mid);
        const half = roadWidth.getX(60) * 0.5;
        assert.ok(half > 4.54 && half < 5);
        assert.ok(-sign * mid[1] > half + 0.18);
        assert.ok(-sign * mid[2] < 13.1 - half - 0.18);
        assert.ok(Math.abs(mid[1] - mid[2]) > 2.4);
        const mesh = scene.getObjectByName("road-details");
        assert.ok(mesh?.visible && mesh.geometry.index.count > 200);
        for (const x of mesh.geometry.attributes.position.array)
          assert.ok(Number.isFinite(x));
      },
    });
});
test("同方向・別層・近すぎ・遠すぎ・片側一車線・別の道が挟まる場合に島を作らない", async () => {
  for (const rows of [
    [a],
    [a, segment(8, -45, 13, 45, 13, three)],
    [a, segment(8, 45, 13, -45, 13, three | BRIDGE)],
    [a, segment(8, 45, -13, -45, -13, three)],
    [a, segment(8, 45, 10, -45, 10, three)],
    [a, segment(8, 45, 19, -45, 19, three)],
    [a, segment(8, 45, 13, -45, 13, ONE_WAY | 32)],
    [a, segment(8, 4, 13, -4, 13, three)],
    [a, b, segment(4, -45, 7, 45, 7, 32)],
  ])
    await runModel({
      rows,
      inspect: ({ g }) => {
        assert.deepEqual(sections(g), []);
      },
    });
});
test("交差点の中央・対向側からの枝・横断位置に縁石を渡さない", async () => {
  const a2 = [segment(8, -45, 0, 0, 0, three), segment(8, 0, 0, 45, 0, three)];
  const b2 = [
    segment(8, 45, 13, 0, 13, three),
    segment(8, 0, 13, -45, 13, three),
  ];
  for (const rows of [
    [...a2, ...b2, segment(6, 0, 0, 0, 13)],
    [a, ...b2, segment(6, 0, 13, 0, 1)],
    [...a2, b, segment(-2, 0, 0)],
  ])
    await runModel({
      rows,
      inspect: ({ g }) => {
        const list = sections(g);
        assert.ok(list.some(([i]) => i === 15));
        assert.ok(list.some(([i]) => i === 45));
        assert.ok(list.every(([i]) => Math.abs(i - 30) > 2));
      },
    });
});
test("数値幅を優先し、幅員区分だけでは付加車線を増設しない", async () => {
  await runModel({
    rows: [a, b],
    details: [
      [
        [0, 0, 0, 102],
        [1, 0, 0, 0, 5],
      ],
      [],
      [],
      [],
    ],
    inspect: ({ g }) => {
      assert.ok(Math.abs(g.attributes.roadWidth.getX(60) - 10.2) < 0.001);
      assert.ok(sections(g).length > 30);
      assert.equal(g.userData.tags[30], three);
    },
  });
});
