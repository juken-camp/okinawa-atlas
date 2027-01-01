import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { instanceView } from "../drive/instance-view.ts";
import { indexLevel } from "../drive/index-level.ts";
import { buildingView, shellRange } from "../drive/building-view.ts";
import { departureWait, frameBudget, frameQueue, seekPreview } from "../drive/frame-budget.ts";

test("端末別の上限、待ち時間、静止時の精細さ、動き出しと回復を分ける", () => {
  const budget = frameBudget(false, true);
  let time = 1;
  const tick = (dt, moving = true) =>
    budget.ratio((time += dt), 393, 852, 3, moving);
  const first = tick(1);
  assert.ok(Math.abs(first ** 2 * 393 * 852 - 810000) < 1);
  tick(600);
  for (let i = 0; i < 90; i++) tick(18);
  assert.equal(budget.level, 0);
  for (let i = 0; i < 18; i++) tick(102);
  assert.equal(budget.level, 3);
  const slow = tick(99);
  assert.equal(slow, first * 0.64);
  const still = tick(200, false);
  assert.ok(still > first && still <= 2);
  assert.equal(tick(29000), slow);
  for (let i = 0; i < 50; i++) tick(16);
  assert.equal(budget.level, 3);
  for (let i = 0; i < 150; i++) tick(16);
  assert.equal(budget.level, 2);
  for (let i = 0; i < 260; i++) tick(16);
  assert.equal(budget.level, 0);
  tick(121);
  tick(130);
  budget.reset();
  tick(5000);
  tick(97);
  budget.ratio((time += 590), 852, 393, 3, true);
  assert.equal(budget.level, 0);
  assert.equal(frameBudget(false, false).ratio(time, 200, 200, 1, true), 1);
  const small = frameBudget(true, false).ratio(time, 600, 400, 2, true);
  assert.ok(Math.abs(small ** 2 * 600 * 400 - 212000) < 1);
});

test("遠景の人物は投影寸法で切り替える。手前に一人でもいると元の形状を使い共有バッファに戻す", () => {
  const geom = new T.SphereGeometry(0.95, 25, 27);
  const full = geom.index.count,
    coarse = 234;
  const scene = new T.Scene(),
    clip = instanceView();
  const m = new T.InstancedMesh(geom, new T.MeshBasicMaterial(), 3);
  m.frustumCulled = false;
  m.castShadow = true;
  indexLevel(m, full - coarse, coarse, 42);
  const sun = new T.DirectionalLight();
  sun.position.set(1, 12, -34);
  sun.target.position.set(1, 0, -34);
  sun.castShadow = true;
  scene.add(m, sun, sun.target);
  const camera = new T.PerspectiveCamera(70, 0.65, 0.1, 200);
  camera.updateMatrixWorld();
  scene.updateMatrixWorld(true);
  function check(z, height, simple) {
    m.setMatrixAt(0, new T.Matrix4().makeTranslation(0, 0, -z));
    m.setMatrixAt(1, new T.Matrix4().makeTranslation(0, 0, -34));
    m.setMatrixAt(2, new T.Matrix4().makeTranslation(20, 0, 2));
    clip.start(scene, camera, sun, height);
    try {
      assert.equal(m.count, 2);
      m.onBeforeShadow();
      assert.equal(geom.drawRange.count, coarse);
      m.onAfterShadow();
      assert.equal(geom.drawRange.count, full - coarse);
      m.onBeforeRender();
      assert.equal(geom.drawRange.start, simple ? full - coarse : 0);
      assert.equal(geom.drawRange.count, simple ? coarse : full - coarse);
      m.onAfterRender();
      assert.deepEqual(geom.drawRange, { start: 0, count: full - coarse });
    } finally {
      clip.restore();
    }
    assert.equal(m.count, 3);
  }
  check(44, 520, true);
  check(44, 1500, false);
  check(2, 500, false);
  check(44, 520, true);
  m.userData.projectedSize(42);
  m.onBeforeRender();
  assert.equal(geom.drawRange.count, coarse);
  m.onAfterRender();
  m.userData.projectedSize(55);
  m.userData.projectedSize(42);
  m.onBeforeRender();
  assert.equal(geom.drawRange.count, full - coarse);
  m.onAfterRender();
});

test("影と視野が異なる建物群で遠景の推定庇だけを省き、屋根・壁・調査件数を保つ", () => {
  const v = [],
    rows = [];
  for (let i = 0; i < 3; i++) {
    const at = v.length / 3;
    for (let j = 0; j < 15; j++) v.push(i * 4, (j % 3) * 0.011, j * 0.003);
    rows.push(
      shellRange(v, at, 0, 0, i !== 1, i === 1, [
        at + 3,
        at + 6,
        at + 9,
        at + 12,
      ]),
    );
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(v, 3));
  const mesh = new T.Mesh(g, new T.MeshBasicMaterial());
  buildingView(mesh, rows);
  const read = () =>
    Array.from(
      g.index.array.slice(
        g.drawRange.start,
        g.drawRange.start + g.drawRange.count,
      ),
    );
  const eye = { intersectsBox: (b) => b.min.x < 5 };
  const shadow = { intersectsBox: (b) => b.min.x > 3 };
  const all = (at) => Array.from({ length: 15 }, (_, i) => at + i);
  const simple = (at) => all(at).filter((n, i) => i % 6 < 3);
  for (const x of [0, 4, 0]) {
    mesh.userData.buildingView(eye, shadow, x, 0, 400);
    const near = x === 0 ? all(0) : simple(0);
    const mid = x === 0 ? simple(15) : all(15);
    assert.deepEqual(read(), [...mid, ...near]);
    assert.equal(mesh.userData.plateauCount, 1);
    assert.equal(mesh.userData.schoolCount, 1);
    mesh.onBeforeShadow();
    assert.deepEqual(read(), [...simple(30), ...mid]);
    mesh.onAfterShadow();
    assert.deepEqual(read(), [...mid, ...near]);
  }
  mesh.userData.buildingView(eye, shadow, 0, 0, 3000);
  assert.deepEqual(read(), [...all(15), ...all(0)]);
});

import {readFileSync} from "node:fs";
import {GLTFLoader} from "three/examples/jsm/loaders/GLTFLoader.js";
import {readSilhouettes,attachSilhouette} from "../drive/silhouette.ts";
import {modelParts} from "../drive/model-parts.ts";

test("実GLBと軽量な影の対応を検査。欠損・不正番号・別モデルは元の形状を壊さない",async()=>{
  const buf=path=>{
    const file=readFileSync("public/"+path);
    return file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength);
  };
  const data=buf("street/silhouettes.bin");
  const streams=readSilhouettes(data);
  assert.ok(streams.size>=30&&data.byteLength<=110000);
  assert.equal(readSilhouettes(data.slice(0,-1)).size,0);
  assert.equal(readSilhouettes(data.slice(0,-2)).size,0);
  const bogus=data.slice(0);
  new Uint16Array(bogus)[4]=65535;
  assert.equal(readSilhouettes(bogus).size,0);
  for(const file of ["kei","taxi","hatch","road-lamp"]){
    const {scene}=await new GLTFLoader().parseAsync(buf("street/"+file+".glb"),"");
    const parts=modelParts(scene);
    let original=0, depth=0;
    for(const {mesh,steering} of parts){
      const g=mesh.geometry;
      const before=g.index.array.slice();
      const copies=steering?2:1;
      original+=before.length*copies;
      const mismatch=g.clone();
      mismatch.index.array[0]^=1;
      assert.equal(attachSilhouette(mismatch,streams,36),undefined);
      assert.equal(attachSilhouette(g,new Map(),36),undefined);
      const setup=attachSilhouette(g,streams,36);
      if(!setup){
        assert.deepEqual(g.index.array,before);
        depth+=before.length*copies;
        continue;
      }
      assert.deepEqual(g.index.array.slice(0,before.length),Uint16Array.from(before));
      const inst=new T.InstancedMesh(g,mesh.material,3);
      setup(inst);
      inst.onBeforeShadow();
      depth+=g.drawRange.count*copies;
      assert.equal(g.drawRange.start,before.length);
      assert.equal(g.drawRange.start+g.drawRange.count,g.index.count);
      inst.onAfterShadow();
      assert.deepEqual(g.drawRange,{start:0,count:before.length});
    }
    assert.ok(depth/original<.51,file);
  }
});

test("壁の左右・灯具までの距離はカメラと影の両方で同じ面を追う", () => {
  const scene = new T.Scene();
  const g = new T.BoxGeometry(1, 1, 1);
  const walls = new T.InstancedMesh(g, new T.MeshBasicMaterial(), 72);
  const coords = new T.InstancedBufferAttribute(new Float32Array(72 * 2), 2);
  const original = coords.array;
  walls.userData.instanceField = "fixtureAxis";
  g.setAttribute("fixtureAxis", coords);
  walls.count = 72;
  walls.frustumCulled = false;
  walls.castShadow = true;
  const matrix = new T.Matrix4();
  for (let i = 0; i < 72; i++) {
    // Interleave visible surfaces, shadow-only casters and culled surfaces.
    walls.setMatrixAt(i, matrix.makeTranslation(i % 3 === 0 ? 120 : 0, 0, -i));
    coords.setXY(i, 2*i, i%2 ? 4.5 : -4.5);
  }
  const sun = new T.DirectionalLight();
  sun.position.set(0, 10, -51);
  sun.target.position.set(0, 0, -51);
  scene.add(walls, sun, sun.target);
  scene.updateMatrixWorld(true);
  const cam = new T.PerspectiveCamera(70, 1, 4, 40);
  cam.updateMatrixWorld();
  const check = () => {
    assert.ok(walls.count > 1 && walls.count < 72);
    for (let k = 0; k < walls.count; k++) {
      walls.getMatrixAt(k, matrix);
      const station = -matrix.elements[14];
      assert.equal(coords.getX(k), 2 * station);
      assert.equal(coords.getY(k), station % 2 ? 4.5 : -4.5);
    }
  };
  const clip = instanceView();
  for (const shadow of [false, true, false]) {
    sun.castShadow = shadow;
    clip.start(scene, cam, sun, 540);
    try {
      check();
      if (shadow) {
        walls.onBeforeShadow();
        check();
        walls.onAfterShadow();
        check();
      }
    } finally {
      clip.restore();
    }
    assert.equal(walls.count,72);
    assert.equal(coords.array, original);
    assert.equal(coords.getX(33),66);
  }
});

test("空のインスタンスだけを描画準備から外し、影、子要素、シーク時の再出現を守る", () => {
  const scene = new T.Scene();
  const cam = new T.PerspectiveCamera(58, 1, 0.1, 70);
  const sun = new T.DirectionalLight();
  sun.position.set(0, 9, 0.25);
  sun.castShadow = true;
  const clip = instanceView();
  const sphere = new T.SphereGeometry(0.2, 32, 20);
  const add = (n, z = -4) => {
    const mesh = new T.InstancedMesh(sphere, new T.MeshBasicMaterial(), 2);
    mesh.frustumCulled = false;
    mesh.count = n;
    mesh.setMatrixAt(0, new T.Matrix4().makeTranslation(0, 0, z));
    scene.add(mesh);
    return mesh;
  };
  const vacant = add(0),
    behind = add(1, 2);
  const populated = add(1),
    owner = add(0);
  const hidden = add(1);
  hidden.visible = false;
  const custom = add(0);
  custom.onBeforeShadow = () => {};
  const caster = add(1, 2);
  caster.castShadow = true;
  owner.add(new T.Mesh());
  scene.add(sun, sun.target);
  cam.updateMatrixWorld();
  scene.updateMatrixWorld(true);
  const frame = () => clip.start(scene, cam, sun, 480);
  frame();
  try {
    assert.equal(vacant.visible, false);
    assert.equal(behind.visible, false);
    assert.equal(owner.visible, true);
    assert.equal(populated.visible, true);
    assert.equal(custom.visible, true);
    assert.equal(caster.visible, true);
    assert.equal(caster.count, 0);
    caster.onBeforeShadow();
    assert.equal(caster.count, 1);
    caster.onAfterShadow();
    assert.equal(caster.count, 0);
  } finally {
    clip.restore();
  }
  assert.equal(vacant.visible && behind.visible, true);
  assert.equal(hidden.visible, false);
  assert.equal(caster.count, 1);
  vacant.count = 1;
  sun.castShadow = false;
  behind.setMatrixAt(0, new T.Matrix4().makeTranslation(0, 0, -8));
  frame();
  assert.ok(vacant.visible && behind.visible && !caster.visible);
  clip.restore();
  assert.equal(caster.visible, true);
});

test("停止時の移動は一部の敷地だけの描画をまとめ、操作と期限を優先する", () => {
  const gate = seekPreview();
  assert.equal(gate.wait(1000, true, 96), 0);
  gate.queue();
  assert.equal(gate.wait(1110, true, 96), 96);
  gate.queue();
  assert.equal(gate.wait(1130, true, 96), 76);
  assert.equal(gate.wait(1140, false, 96), 0);
  gate.reset();
  assert.equal(gate.wait(1150, true, 96), 0);
  gate.queue();
  assert.equal(gate.wait(1200, true, 640), 640);
  gate.queue();
  assert.equal(gate.wait(1841, true, 640), 0);
  gate.reset();
  gate.queue();
  assert.equal(gate.wait(1850, true, 640), 640);
});

test("街灯の照射範囲ではカメラ外の物体も影を作り、目線の描画後に行列を復元する", () => {
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(58, 1, 0.1, 60);
  const spot = new T.SpotLight(0xffffff, 1, 12, 0.48);
  spot.castShadow = true;
  spot.position.set(6, 4, 2);
  spot.target.position.set(6, 0, 2);
  spot.shadow.camera.near = 0.2;
  const batch = new T.InstancedMesh(
    new T.SphereGeometry(0.25, 24, 16),
    new T.MeshBasicMaterial(),
    3,
  );
  batch.frustumCulled = false;
  batch.castShadow = true;
  batch.setMatrixAt(0, new T.Matrix4().makeTranslation(0, 0, -6));
  batch.setMatrixAt(1, new T.Matrix4().makeTranslation(6, 0, 2));
  batch.setMatrixAt(2, new T.Matrix4().makeTranslation(10, 20, 11));
  scene.add(spot, spot.target, batch);
  scene.updateMatrixWorld(true);
  camera.updateMatrixWorld();
  const before = batch.instanceMatrix.array;
  const clip = instanceView();
  try {
    clip.start(scene, camera, spot, 540);
    assert.equal(batch.count, 1);
    batch.onBeforeShadow();
    assert.equal(batch.count, 2);
    assert.equal(batch.instanceMatrix.array[28], 6);
    batch.onAfterShadow();
    assert.equal(batch.count, 1);
    assert.equal(batch.instanceMatrix.array[14], -6);
  } finally {
    clip.restore();
  }
  assert.equal(batch.instanceMatrix.array, before);
  assert.equal(batch.count, 3);
  assert.equal(batch.castShadow, true);
});

test("一時停止後も処理中のフレームを積み増さない。描画待ちは読み戻さず解除できる", () => {
  const issued = [], deleted = [];
  let status = 1;
  const gl = {
    TIMEOUT_EXPIRED: 1,
    SYNC_GPU_COMMANDS_COMPLETE: 2,
    fenceSync(condition, flags) {
      assert.deepEqual([condition, flags], [2, 0]);
      const fence = {};
      issued.push(fence);
      return fence;
    },
    clientWaitSync(fence, flags, timeout) {
      assert.equal(fence, issued.at(-1));
      assert.deepEqual([flags, timeout], [0, 0]);
      return status;
    },
    deleteSync(fence) { deleted.push(fence); },
  };
  const cpu = frameQueue(gl, true);
  assert.ok(cpu.available(0));
  cpu.submitted(10, false);
  assert.equal(cpu.available(5000), false);
  assert.equal(deleted.length, 0);
  status = 0;
  assert.equal(cpu.available(5001), true);
  assert.equal(deleted[0], issued[0]);
  status = 1;
  cpu.submitted(6000, false);
  assert.equal(cpu.available(6001), false);
  assert.equal(cpu.available(30000), true);
  cpu.submitted(30001, false);
  cpu.release();
  cpu.release();
  assert.deepEqual(deleted, issued);
  assert.equal(deleted.length, 3);

  const gpu = frameQueue(gl, false);
  gpu.submitted(0, false);
  assert.equal(issued.length, 3);
  gpu.submitted(100, true);
  assert.equal(gpu.available(900), false);
  assert.equal(gpu.available(1000), true);
  status = -1;
  gpu.submitted(1010, true);
  assert.equal(gpu.available(1011), true);
  assert.deepEqual(deleted, issued);

  const fallback = frameQueue(undefined, true);
  fallback.submitted(1, true);
  assert.ok(fallback.available(2));
  fallback.release();
});

test("出発時の低速な読み込みでは素材・地形の完了だけで猶予を更新し、揃い次第表示", () => {
  const gate = departureWait();
  // WebKit trace, relative to the first terrain request.
  assert.equal(gate.wait(0, false, 1, 0, false), 12000);
  assert.equal(gate.wait(6800, false, 27, 0, false), 6400);
  assert.equal(gate.wait(8898, false, 29, 1, false), 6400);
  assert.equal(gate.wait(10711, false, 29, 1, false), 4587);
  assert.equal(gate.wait(12446, false, 32, 1, false), 6400);
  assert.equal(gate.wait(13800, false, 32, 2, false), 6400);
  assert.equal(gate.wait(14000, false, 32, 2, true), 6400);
  assert.equal(gate.wait(14021, true, 33, 2, true), 0);
});

test("欠損・中断・地図の再描画により覆いが残らない。徒歩と車の切替では別の待ち時間", () => {
  const gate = departureWait();
  for (let t = 120; t < 13000; t += 50) {
    assert.equal(gate.wait(t, false, 9, 1, false), Math.max(0, 12120-t));
  }
  assert.equal(gate.wait(13500, false, 10, 2, true), 0);
  gate.reset();
  assert.equal(gate.wait(16000, true, 20, 1, true), 0);
  assert.equal(gate.wait(16100, false, 20, 1, true), 0);
  gate.reset();
  assert.equal(gate.wait(17000, false, 20, 1, true), 12000);
  assert.equal(gate.wait(27000, false, 20, 0, false), 2000);
  assert.equal(gate.wait(27600, false, 20, 1, true), 1400);
  for (let n = 1; n <= 45; n++) {
    const now = 28000 + n * 1600;
    assert.equal(gate.wait(now, false, 20+n, 2, true), Math.max(0, Math.min(6400, 91000-now)));
  }
});
test("ほかのアプリに移動した時間は出発準備の猶予に含めない", () => {
  const gate = departureWait();
  assert.equal(gate.wait(450, false, 1, 0, false), 12000);
  gate.hide(4450);
  gate.hide(24450);
  assert.equal(gate.wait(104450, false, 1, 0, false), 8000);
  assert.equal(gate.wait(105450, false, 1, 0, false), 7000);
  assert.equal(gate.wait(112450, false, 1, 0, false), 0);
  gate.reset();
  assert.equal(gate.wait(112500, false, 2, 1, true), 12000);
  assert.equal(gate.wait(112501, true, 2, 1, true), 0);
});
