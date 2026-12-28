import { test } from "node:test";
import { passageSpace } from "../../scripts/roads/tunnel-space.mjs";
import assert from "node:assert/strict";
import { Raycaster, Vector3 } from "three";
import { tunnelRoutes } from "../../scripts/roads/tunnel-routes.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { segment, runModel } from "../../scripts/roads/model.mjs";

const route = (id) => tunnelRoutes().find((c) => c.id === "pass-" + id);
const rayAt = ({ scene, g, at, length }, m, s, dy, along, up) => {
  const t = m / length,
    p = at(t),
    v = at(t + 0.0001)
      .sub(at(t - 0.0001))
      .normalize();
  p.y = g.userData.deck(t) + dy / 69;
  p.x += (s * v.z) / 69;
  p.z -= (s * v.x) / 69;
  const ray = new Raycaster(
    p,
    new Vector3(along * v.x, up, along * v.z).normalize(),
  );
  const meshes = scene.children.filter(
    (x) => x.visible && ["road-lining", "road-portals"].includes(x.name),
  );
  const hit = ray.intersectObjects(meshes, false)[0];
  return hit ? hit.distance * 69 : Infinity;
};
test("タクジの坑口の上に胸壁があり、車道と歩く位置を塞がない", async () => {
  await inspectCourse(route("takuji-car"), (ctx) => {
    const { scene, g, length } = ctx;
    scene.updateMatrixWorld(true);
    const { under } = g.userData;
    const rim = (under.indexOf(1) * length) / (under.length - 1);
    const gate = scene.getObjectByName("road-portals"),
      liner = scene.getObjectByName("road-lining");
    assert.ok(gate?.visible && liner?.visible);
    const lintel = rayAt(ctx, rim - 18, 0, 7.5, 1, 0);
    assert.ok(lintel > 10 && lintel < 20, String(lintel));
    for (const x of [-3.44, -2, 0, 2, 3.44]) {
      for (let i = -7; i < 50; i += 1.5) {
        const h = rayAt(ctx, rim + i, x, 0.2, 0, 1);
        assert.ok(h > 4.32, JSON.stringify({ x, i, h }));
        if (i >= -0.5) assert.ok(h < 4.8, JSON.stringify({ x, i, h }));
      }
    }
    assert.ok(liner.userData.walkWalls?.length > 100);
    assert.ok(liner.geometry.index.count / 3 < 18000);
  });
});
test("端部の照明が滑らかに変わり、途中からの読み込みや上空の切替で偽の坑口を作らない", async () => {
  await inspectCourse(
    route("okita-car"),
    async ({ scene, g, length, update }) => {
      const n = g.userData.under.length - 1;
      const over = { value: 0 };
      scene.children.find((x) => x.geometry === g).material.userData.overhead =
        over;
      // The course starts just 2 m before the structure and the initial
      // station is in the middle. Use its full open approach at the far end.
      await update(1);
      const cover = g.attributes.cover;
      assert.ok(cover?.normalized);
      assert.equal(cover.itemSize, 2);
      const i = g.userData.under.lastIndexOf(1);
      assert.ok(cover.getX((i + 10) * 2) < 0.01);
      assert.ok(cover.getX((i - 4) * 2) > 0.99);
      const a = cover.getY(2 * i),
        b = cover.getY(2 * (i - 20)),
        c = cover.getY(2 * (i - 100));
      assert.ok(a > b && b > c);
      const lining = scene.getObjectByName("road-lining");
      const gate = scene.getObjectByName("road-portals");
      assert.ok(gate.visible);
      await update(0.52);
      assert.ok(lining.visible && !gate.visible);
      assert.ok(cover.getX(2 * Math.floor(n * 0.52)) > 0.99);
      assert.ok(cover.getY(2 * Math.floor(n * 0.52)) < 0.01);
      over.value = 0.5;
      await update(0.52);
      assert.equal(lining.visible, false);
      over.value = 0;
      await update(0.52);
      assert.equal(lining.visible, true);
      await update(1);
      assert.ok(gate.visible);
      assert.equal(cover.getY(2 * i), a);
      assert.ok(length > 1800);
    },
  );
});
test("トンネルのない道路と短い地下道に坑口を足さず、車道のリソースを解放", async () => {
  for (const rows of [
    [segment(6, -45, 0, 45, 0, 64)],
    [
      segment(6, -45, 0, -6, 0, 64),
      segment(16, -6, 0, 6, 0, 64),
      segment(6, 6, 0, 45, 0, 64),
    ],
  ])
    await runModel({
      rows,
      inspect: ({ scene, g, roads }) => {
        assert.ok(!scene.getObjectByName("road-portals")?.visible);
        assert.ok(g.attributes.cover?.array.every((x) => x === 0));
        assert.ok(Object.keys(g.attributes).length <= 16);
        roads.dispose();
        assert.equal(scene.children.length, 0);
      },
    });
});

for (const id of [
  "takuji-walk",
  "takuji-walk-rev",
  "ginama-walk",
  "ginama-walk-rev",
  "iso-w-car",
]) {
  test("坑口・坑内の断面と通行位置 " + id, async () => {
    const c = route(id);
    for (const backing of [false, true]) {
      const report = await passageSpace(c, backing);
      assert.ok(report.triangles > 0);
      assert.ok(report.bore > 100);
      assert.equal(report.contacts, 0, JSON.stringify(report));
      if (!backing || id === "iso-w-car")
        assert.equal(report.overlap, 0, JSON.stringify(report));
    }
  });
}
