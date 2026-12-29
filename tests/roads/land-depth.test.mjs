import { test } from "node:test";
import assert from "node:assert/strict";
import { throughRoutes } from "../../scripts/roads/tunnel-routes.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { landDepth } from "../../scripts/roads/land-depth.mjs";
import { easeBranches } from "../../drive/roads/branch-grades.ts";
import { setApproaches } from "../../drive/verge.ts";

// Actual browser pose (393 x 852). A distant side road used to show
// through the bank above the junction. The visible road in front of it
// must still pass the depth test.
test("国頭の切土を透かして奥の脇道を描かず、手前の路面を隠さない", async (t) => {
  const c = throughRoutes().find((c) => c.id === "coast-walk-rev");
  const pose = {
    metres: 5782.803587363583,
    camera: [383.3611079208812, 0.4574791187524787, -596.4725719059221],
    euler: [-0.2378897548897552, -2.262315995893154, 0],
    fov: 83,
    buffer: [393, 852],
  };
  await inspectCourse(
    { ...c, metres: pose.metres },
    async (ctx) => {
      await ctx.update(pose.metres / ctx.length);
      const joined = landDepth(ctx, pose);
      t.diagnostic(JSON.stringify({ joined }));
      assert.ok(joined.behind > 0);
      assert.ok(joined.pixels - joined.behind > 120000);
      assert.equal(joined.clipped, 0);
      assert.equal(joined.through, 0);
      assert.ok(joined.passes > 0);
      assert.equal(joined.triangles, 0);
      assert.ok(!ctx.scene.getObjectByName("road-land-depth"));

      // Preserve the original high-occlusion challenge too. Re-evaluate
      // the same cuts treating each arm independently as in iteration 40,
      // using the camera, terrain and depth adapter from the same run.
      const b = ctx.scene.children.find(
        (o) => o.geometry?.attributes.carriage,
      ).geometry;
      const { positions, state, pairs, terrain } = b.userData.gradingInput;
      const cuts = easeBranches(
        positions,
        b.index.array,
        state,
        pairs,
        ctx.height,
      );
      b.attributes.position.array.set(positions);
      setApproaches(ctx.g.userData.deck, [...terrain, cuts]);
      const shot = landDepth(ctx, pose);
      t.diagnostic(JSON.stringify(shot));
      assert.ok(shot.behind > 3500);
      assert.ok(shot.pixels - shot.behind > 120000);
      assert.equal(shot.clipped, 0);
      assert.equal(shot.through, 0);
      assert.ok(shot.passes > 0);
      assert.equal(shot.triangles, 0);
      assert.ok(!ctx.scene.getObjectByName("road-land-depth"));
    },
    { trackArms: true },
  );
});

test("地形自身の描画だけで深度を更新し、別経路・影・解放済みの区画・他の描画処理に持ち越さない", async () => {
  const {
    Scene,
    PerspectiveCamera,
    Mesh,
    PlaneGeometry,
    MeshStandardMaterial,
    MeshDepthMaterial,
  } = await import("three");
  const { roadRelief, registerRelief } = await import(
    "../../drive/roads/land-depth.ts"
  );
  const scene = new Scene(),
    cam = new PerspectiveCamera();
  const layer = roadRelief(scene);
  const deck = () => 1,
    next = () => 2;
  const normal = new MeshStandardMaterial({
    transparent: true,
    depthWrite: false,
  });
  const other = new MeshDepthMaterial({ depthWrite: false });
  const tile = new Mesh(new PlaneGeometry(128, 128), normal);
  tile.position.set(-128, 0, 0);
  tile.renderOrder = -3;
  scene.add(tile);
  let hits = 0;
  const before = (tile.onBeforeRender = function () {
    assert.equal(this, tile);
    hits++;
  });
  const after = (tile.onAfterRender = function () {
    assert.equal(this, tile);
    assert.equal(normal.depthWrite, false);
    hits++;
  });
  function draw(g, road = deck, material = normal) {
    cam.userData.road = { deck: road };
    const args = [null, scene, cam, g, material, null];
    tile.onBeforeRender(...args);
    const writing = material.depthWrite;
    tile.onAfterRender(...args);
    assert.equal(material.depthWrite, false);
    return writing;
  }
  function mount(road) {
    const old = tile.geometry,
      g = new PlaneGeometry(128, 128);
    registerRelief(road, g, -128, 0);
    old.dispose();
    tile.geometry = g;
    return g;
  }
  layer.use(deck);
  const a = mount(deck);
  assert.equal(draw(a), true);
  assert.equal(draw(a, next), false);
  assert.equal(draw(a, deck, other), false);
  const b = mount(deck);
  assert.equal(draw(a), false);
  assert.equal(draw(b), true);
  layer.use(next);
  assert.equal(tile.onBeforeRender, before);
  assert.equal(tile.onAfterRender, after);
  assert.equal(draw(b), false);
  const c = mount(next);
  assert.equal(draw(c, next), true);
  c.dispose();
  assert.equal(draw(c, next), false);
  const d = mount(next);
  assert.equal(draw(d, next), true);
  layer.dispose();
  assert.equal(draw(d, next), false);
  assert.equal(hits, 20);
  assert.equal(tile.onBeforeRender, before);
  assert.equal(tile.onAfterRender, after);
  scene.remove(tile);
  d.dispose();
  normal.dispose();
  other.dispose();
});
