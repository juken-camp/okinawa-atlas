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
  streetKey,
  registerBlocker,
  skipLampShadow,
  offAxis,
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
  assert.equal(streetKey(world), undefined);
  assert.deepEqual(lighting.update(cam, 1, 0), { lamps: 2, halos: 4 });
  assert.equal(streetKey(world), spots[0]);
  assert.equal(spots.filter((s) => s.castShadow).length, 1);
  assert.equal(streetKey(world).shadow.needsUpdate, true);
  assert.equal(streetKey(world).shadow.autoUpdate, false);
  assert.ok(streetKey(world).shadow.camera.near < streetKey(world).distance);
  assert.ok(Math.abs(spots[0].position.z * 69 + 7.64 * led.x) < 1e-5);
  assert.ok(Math.abs(spots[0].position.y * 69 - 7.64 * led.y + 0.05) < 1e-5);
  assert.ok(
    spots.every(
      (s) => s.position.y > s.target.position.y && s.distance * 69 <= 22.01,
    ),
  );
  assert.deepEqual(lighting.update(cam, 1, 1), { lamps: 0, halos: 0 });
  assert.equal(streetKey(world), undefined);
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

test("影は前方を照らす灯具を優先し、振り向いても単独光源の強さを変えない", () => {
  assert.equal(offAxis(2, 8, 2), 0);
  assert.equal(offAxis(-8, 8, 2), offAxis(8, 8, 2));
  assert.equal(offAxis(3, -4, 2), 5);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(60, 0.46, 0.005, 10);
  const front = new T.Group(),
    back = new T.Group();
  const panel = (z) => [
    { at: new T.Vector3(0, 0.018, z / 69), axis: new T.Vector3(0, -1, 0) },
  ];
  registerDisplays(front, panel(-9));
  registerDisplays(back, panel(8));
  scene.add(front, back);
  const lights = nightLights(scene, true);
  lights.start();
  lights.update(camera, 1, 0);
  assert.ok(streetKey(scene).position.z < 0);
  assert.equal(streetKey(scene).shadow.mapSize.x, 384);
  camera.rotation.y = Math.PI;
  lights.update(camera, 1, 0);
  assert.ok(streetKey(scene).position.z > 0);
  back.visible = false;
  lights.update(camera, 1, 0);
  const lamp = streetKey(scene);
  const power = lamp.intensity;
  lamp.shadow.map = new T.WebGLRenderTarget(1, 1);
  skipLampShadow(scene);
  assert.equal(streetKey(scene), undefined);
  assert.equal(lamp.intensity, power);
  assert.equal(lamp.shadow.intensity, 0);
  assert.equal(lamp.shadow.needsUpdate, false);
  camera.rotation.y = 0;
  lights.update(camera, 1, 0);
  assert.equal(power, streetKey(scene).intensity);
  assert.equal(lamp.shadow.needsUpdate, true);
  assert.ok(lamp.shadow.intensity > 0);
  lights.dispose();
  assert.equal(streetKey(scene), undefined);
});

test("同じ車、樹木、歩行者の座標を使い、２灯を消さずに影だけ引き継ぐ", () => {
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(58, 0.46, 0.01, 30);
  const screens = new T.Group();
  registerDisplays(
    screens,
    [4, 10].map((z) => ({
      at: new T.Vector3(0, 1.6 / 69, -z / 69),
      axis: new T.Vector3(0, -1, 0),
    })),
  );
  const mesh = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.MeshBasicMaterial(),
    1,
  );
  const part = new T.Matrix4().makeTranslation(10, 0, 0);
  registerBlocker(mesh, 1, part);
  const translation = new T.Matrix4();
  function move(z) {
    mesh.setMatrixAt(
      0,
      translation.makeTranslation(0, 0, -z / 69).multiply(part),
    );
  }
  scene.add(mesh, screens);
  const lights = nightLights(scene);
  lights.start();
  move(10);
  assert.equal(lights.update(cam, 1, 0).lamps, 2);
  assert.ok(Math.abs(streetKey(scene).position.z * 69 + 10) < 1e-6);
  move(4);
  assert.equal(lights.update(cam, 1, 0).lamps, 2);
  assert.ok(Math.abs(streetKey(scene).position.z * 69 + 4) < 1e-6);
  move(10);
  mesh.visible = false;
  assert.equal(lights.update(cam, 1, 0).lamps, 2);
  assert.ok(Math.abs(streetKey(scene).position.z * 69 + 4) < 1e-6);
  lights.dispose();
});
