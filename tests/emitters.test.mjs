import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { modelParts } from "../drive/model-parts.ts";
import {
  lensPosition,
  registerLens,
  registerDisplays,
  poolWeight,
  nightLights,
} from "../drive/emitters.ts";

async function load(name) {
  const data = readFileSync(
    new URL("../public/street/" + name + ".glb", import.meta.url),
  );
  const { scene } = await new GLTFLoader().parseAsync(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    "",
  );
  return modelParts(scene);
}

test("各車のGLBで屋根やナンバーから前照灯と尾灯を分離する", async () => {
  for (const car of ["kei", "taxi", "hatch"]) {
    const parts = await load(car);
    for (const [label, kind, d] of [
      ["Headlight", "head", -1],
      ["Tail", "tail", 1],
    ]) {
      const { mesh, base } = parts.find((p) => p.mesh.material.name === label);
      const q = lensPosition(mesh.geometry, base, kind);
      assert.ok(
        q.x > 0.22 && q.x < 0.47 && q.y > 0.25 && q.y < 0.45 && d * q.z > 0.9,
        car + " " + label,
      );
    }
  }
});
test("街灯の発光面に実際の行列を適用し、地面からの距離と照明数を制限", async () => {
  const { mesh, base } = (await load("road-lamp")).find(
    (p) => p.mesh.material.name === "LED panel",
  );
  const led = lensPosition(mesh.geometry, base, "street");
  assert.ok(
    led.x > 0.23 &&
      led.x < 0.27 &&
      led.y > 0.97 &&
      led.y < 0.99 &&
      Math.abs(led.z) < 0.001,
  );
  const world = new T.Scene(),
    cam = new T.PerspectiveCamera();
  const group = new T.Group(),
    batch = new T.InstancedMesh(mesh.geometry, mesh.material, 4);
  world.add(group);
  group.add(batch);
  registerLens(batch, base, mesh.material.name);
  for (let n = 0; n < 4; n++) {
    const t = new T.Matrix4()
      .makeRotationY(Math.PI / 2)
      .scale(new T.Vector3().setScalar(7.64 / 69));
    t.setPosition((n * 18) / 69, 0, 0);
    batch.setMatrixAt(n, t.multiply(base));
  }
  const lighting = nightLights(world);
  lighting.start();
  const spots = [];
  world.traverse((obj) => {
    if (obj.isSpotLight) spots.push(obj);
  });
  assert.equal(spots.length, 2);
  assert.deepEqual(lighting.update(cam, 1, 0), { lamps: 2, halos: 4 });
  assert.ok(Math.abs(spots[0].position.z * 69 + 7.64 * led.x) < 1e-5);
  assert.ok(Math.abs(spots[0].position.y * 69 - 7.64 * led.y + 0.05) < 1e-5);
  assert.ok(
    spots.every(
      (s) => s.position.y > s.target.position.y && s.distance * 69 <= 22.01,
    ),
  );
  assert.deepEqual(lighting.update(cam, 1, 1), { lamps: 0, halos: 0 });
  group.visible = false;
  assert.deepEqual(lighting.update(cam, 1, 0), { lamps: 0, halos: 0 });
  group.visible = true;
  assert.deepEqual(lighting.update(cam, 0, 0), { lamps: 0, halos: 0 });
  const active = [];
  world.traverseVisible((obj) => {
    if (obj.isLight || obj.isPoints) active.push(obj);
  });
  assert.equal(active.length, 0);
  lighting.dispose();
  assert.equal(world.children.length, 1);
});
test("灯具が離れると減光し、入れ替わりや遠景で不連続に点滅しない", () => {
  assert.equal(poolWeight(2, 15), 1);
  assert.equal(poolWeight(55, Infinity), 0);
  assert.equal(poolWeight(26, 26), 0);
  let previous = 1;
  for (let m = 0; m <= 40; m += 0.01) {
    const q = poolWeight(m, 36);
    assert.ok(q >= 0 && q <= previous && previous - q <= 0.003);
    previous = q;
  }
});

test("自販機の発光は向きと配置を追い、昼・遠景・読込解除時に漏れず街灯と2灯を共用", () => {
  const scene = new T.Scene(),
    cam = new T.Camera(),
    tile = new T.Group(),
    panel = new T.Group();
  tile.position.set(24 / 69, 0, -18 / 69);
  tile.scale.setScalar(1 / 69);
  tile.rotation.y = Math.PI / 2;
  tile.add(panel);
  scene.add(tile);
  const at = new T.Vector3(1, 1.3, 0),
    axis = new T.Vector3(0, -0.58, 0.84);
  registerDisplays(panel, [{ at, axis }]);
  const pool = nightLights(scene);
  pool.start();
  const lamps = [];
  scene.traverse((o) => {
    if (o.isSpotLight) lamps.push(o);
  });
  assert.equal(lamps.length, 2);
  cam.position.set(28 / 69, 1.6 / 69, -19 / 69);
  assert.deepEqual(pool.update(cam, 1, 0), { lamps: 1, halos: 0 });
  const beam = lamps.find((l) => l.intensity > 0);
  assert.ok(
    beam.distance * 69 < 4 && beam.intensity < 0.017 && beam.intensity > 0.009,
  );
  assert.ok(
    beam.position.distanceTo(new T.Vector3(24 / 69, 1.3 / 69, -19 / 69)) < 1e-8,
  );
  assert.ok(
    beam.target.position.x > beam.position.x &&
      beam.target.position.y < beam.position.y,
  );
  cam.position.x += 19 / 69;
  assert.equal(pool.update(cam, 1, 0).lamps, 0);
  assert.ok(lamps.every((s) => s.intensity === 0));
  cam.position.x -= 19 / 69;
  assert.equal(pool.update(cam, 0, 0).lamps, 0);
  assert.equal(pool.update(cam, 1, 1).lamps, 0);
  assert.equal(pool.update(cam, 1, 0).lamps, 1);
  panel.removeFromParent();
  assert.equal(pool.update(cam, 1, 0).lamps, 0);
  pool.dispose();
  assert.deepEqual(scene.children, [tile]);
});
