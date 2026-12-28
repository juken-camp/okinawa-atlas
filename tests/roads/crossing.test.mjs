import { test } from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { runModel, segment } from "../../scripts/roads/model.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { selected } from "../../scripts/roads/courses.mjs";

const through = (bits = 0) => [
  segment(6, -45, 0, 0, 0, bits),
  segment(6, 0, 0, 45, 0, bits),
];
const marked = (n) => [[], [[n, 2]], [], []];
const frame = (a, i) => [a.getX(i), a.getY(i), a.getZ(i), a.getW(i)];
test("徒歩で右折しても横断歩道の白帯を車道の向きに固定し、枝道側の描画も一致する", async () => {
  const at = (t) =>
    new Vector3(
      64 + (Math.min(t - 0.5, 0) * 90) / 69,
      0,
      64 + (Math.max(0, t - 0.5) * 90) / 69,
    );
  await runModel({
    rows: [...through(), segment(-2, 0, 0)],
    details: marked(2),
    paths: [[16384, 16384, 0, 300, 3]],
    walking: true,
    at,
    inspect: ({ g, scene }) => {
      const a = g.attributes.crossPaint;
      assert.ok(a);
      for (let i = 56; i < 68; i++)
        assert.deepEqual(frame(a, i), [64, 64, 3, 0]);
      const b = scene.children.find((c) => c.geometry?.attributes.carriage)
        .geometry.attributes.crossPaint;
      assert.ok(b);
      let used = 0;
      for (let i = 0; i < b.count; i++)
        if (b.getZ(i)) {
          used++;
          assert.deepEqual(frame(b, i), [64, 64, 3, 0]);
        }
      assert.ok(used >= 4);
    },
  });
});
test("横断する道路の特定が難しい4方向の中心・高架・別層には横断歩道を描かない", async () => {
  for (const [roads, extra] of [
    [[...through(), segment(6, 0, -35, 0, 0), segment(6, 0, 0, 0, 35)], []],
    [through(BRIDGE), []],
    [
      through(),
      [
        [0, 0, 0, 0, 0, 0, 0, -1],
        [1, 0, 0, 0, 0, 0, 0, -1],
      ],
    ],
  ]) {
    await runModel({
      rows: [...roads, segment(-2, 0, 0)],
      details: [extra, ...marked(roads.length).slice(1)],
      inspect: ({ g }) => {
        assert.ok(g.attributes.crossPaint?.array.every((x) => x === 0));
      },
    });
  }
});
test("久米島高校手前で経路が車道から離れる位置にも平行な白帯を設定する", async () => {
  const c = selected().find((v) => v.id === "kume-school");
  if (!c) return;
  await inspectCourse({ ...c, metres: 450 }, ({ g }) => {
    const { crossPaint: a, uv, crossingM } = g.attributes;
    const yaw = [];
    for (let i = 0; i < uv.count; i += 2) {
      if (Math.abs(uv.getY(i) - 462.3) > 3.2) continue;
      assert.ok(Math.abs(crossingM.getX(i)) < 4);
      assert.ok(a);
      const p = frame(a, i);
      assert.ok(Math.abs(Math.hypot(...p.slice(2)) - 3) < 0.1);
      yaw.push(Math.atan2(p[2], -p[3]));
    }
    assert.ok(yaw.length >= 4);
    assert.ok(Math.max(...yaw) - Math.min(...yaw) < 0.001);
    assert.ok(
      Math.abs(Math.sin(yaw[0])) > 0.35 && Math.abs(Math.sin(yaw[0])) < 0.48,
    );
  });
});
