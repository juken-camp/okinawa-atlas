import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Vector3,
  Vector4,
} from "three";
import { streetGrid } from "../../drive/verge.ts";
import { roadRelief } from "../../drive/roads/land-depth.ts";
import { focusTerrain } from "../../drive/roads/visibility.ts";

function hill() {
  const scene = new Scene();
  const renderer = roadRelief(scene);
  const at = (t) => new Vector3(-5106.08 + t * 4, 0, 3264.03 + t * 2);
  const deck = (t) => 1 + 0.18 * t;
  const journey = { at, deck, t: 0.5, length: 310 };
  const tile = new Mesh(
    new PlaneGeometry(128, 128),
    new MeshStandardMaterial({ transparent: true, depthWrite: false }),
  );
  tile.renderOrder = -3;
  tile.position.set(-5120, 0, 3200);
  scene.add(tile);
  renderer.use(deck);
  const height = (x, z) =>
    0.86 + 0.48 * Math.sin(x * 2.21) * Math.cos(z * 2.73);
  const g = streetGrid(-5120, 3200, -5104, 3264, height, journey);
  tile.geometry.dispose();
  tile.geometry = g;
  tile.updateMatrixWorld(true);
  const camera = new PerspectiveCamera(83, 393 / 852, 0.002, 12);
  camera.userData.road = journey;
  const args = [{}, scene, camera, g, tile.material, null];
  const release = () => {
    renderer.dispose();
    g.dispose();
    tile.material.dispose();
  };
  return { journey, tile, g, camera, args, release };
}

// Independent necessary condition. A triangle cannot be discarded
// unless every vertex is outside the same homogeneous clip plane.
// Preserve the order even where two layers are visible along one ray.
function masks(camera, tile) {
  const a = tile.geometry.attributes.position;
  const m = new Matrix4()
    .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    .multiply(tile.matrixWorld);
  const bits = new Uint8Array(a.count),
    v = new Vector4();
  for (let i = 0; i < a.count; i++) {
    const { x, y, z, w } = v
      .set(a.getX(i), a.getY(i), a.getZ(i), 1)
      .applyMatrix4(m);
    bits[i] =
      Number(x < -w) |
      (Number(x > w) << 1) |
      (Number(y < -w) << 2) |
      (Number(y > w) << 3) |
      (Number(z < -w) << 4) |
      (Number(z > w) << 5);
  }
  return bits;
}

test("坂の格子を車・横画面・見回し・真上から描く時だけ視錐台外を省く", (t) => {
  const { journey, tile, g, camera, args, release } = hill();
  t.after(release);
  const source = g.index.array,
    normal = g.attributes.normal,
    height = g.attributes.position;
  let total = 0,
    sent = 0,
    kept = 0;
  for (let k = 0; k < 12; k++) {
    const eye = journey.at((k + 1) / 14);
    camera.position.copy(eye);
    camera.position.y = journey.deck(k / 12) + (k === 7 ? 1.5 : 0.024);
    camera.rotation.set(
      k === 7 ? -Math.PI / 2 : ((k % 3) - 1) * 0.19,
      k * 1.764,
      0,
      "YXZ",
    );
    camera.aspect = k % 2 ? 852 / 393 : 320 / 697;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    focusTerrain(journey.deck, eye);
    if (k === 6) {
      for (let i = 0; i < height.count; i += 67)
        height.setY(i, height.getY(i) + 0.89);
      height.needsUpdate = true;
    }
    const initial = source.slice();
    const code = masks(camera, tile);
    tile.onBeforeRender(...args);
    const data = g.index.array,
      end = Math.min(data.length, g.drawRange.count);
    assert.equal(end % 3, 0);
    let j = 0;
    for (let i = 0; i < source.length; i += 3) {
      const a = initial[i],
        b = initial[i + 1],
        c = initial[i + 2];
      if (j < end && data[j] === a && data[j + 1] === b && data[j + 2] === c)
        j += 3;
      else if (!(code[a] & code[b] & code[c]))
        assert.fail("visible triangle was lost at " + k + " / " + i);
      if (!(code[a] & code[b] & code[c])) kept += 3;
    }
    assert.equal(j, end, "unexpected triangles");
    sent += end;
    total += source.length;
    tile.onAfterRender(...args);
    assert.equal(g.index.array, source);
    assert.deepEqual(source, initial);
    assert.equal(g.drawRange.start, 0);
    assert.equal(g.drawRange.count, Infinity);
    assert.equal(g.attributes.normal, normal);
  }
  t.diagnostic(
    JSON.stringify({ total: total / 3, sent: sent / 3, protected: kept / 3 }),
  );
  assert.ok(
    sent < total * 0.5,
    "more than half the out-of-view tile was submitted",
  );
});

test("道路のカメラでない描画やワイヤーフレーム・別の描画範囲には手を加えない", (t) => {
  const { journey, tile, g, camera, args, release } = hill();
  t.after(release);
  camera.userData.road = undefined;
  tile.onBeforeRender(...args);
  assert.equal(g.drawRange.count, Infinity);
  tile.onAfterRender(...args);
  tile.material.wireframe = true;
  camera.userData.road = journey;
  tile.onBeforeRender(...args);
  assert.equal(g.drawRange.count, Infinity);
  tile.onAfterRender(...args);
  tile.material.wireframe = false;
  g.setDrawRange(0, 432);
  tile.onBeforeRender(...args);
  assert.equal(g.drawRange.count, 432);
  tile.onAfterRender(...args);
  assert.equal(g.drawRange.count, 432);
});

test("描画途中の破棄でも共有材質と全断面の索引を元に戻す", (t) => {
  const { journey, tile, g, camera, args, release } = hill();
  t.after(release);
  const pos = journey.at(0.5);
  camera.position.set(pos.x, journey.deck(0.5) + 0.05, pos.z);
  camera.updateMatrixWorld(true);
  const index = g.index,
    original = index.array;
  tile.onBeforeRender(...args);
  assert.ok(g.drawRange.count > 0 && g.drawRange.count < index.count);
  assert.notEqual(index.array, original);
  assert.equal(tile.material.depthWrite, true);
  g.dispose();
  assert.equal(index.array, original);
  assert.equal(g.drawRange.count, Infinity);
  assert.equal(tile.material.depthWrite, false);
});

test("描画後の並べ替えを挟んで別のカメラに切り替えても GPU の隅を戻す", (t) => {
  const { journey, tile, g, camera, args, release } = hill();
  t.after(release);
  const index = g.index,
    source = index.array,
    gpu = source.slice();
  function upload() {
    // WebGLAttributes uploads the entire array only if there are
    // no explicit update ranges. An order change normally touches
    // just the moving part of this tile, not its four fixed corners.
    if (!index.updateRanges.length) gpu.set(index.array);
    for (const { start, count } of index.updateRanges)
      gpu.set(index.array.subarray(start, start + count), start);
    index.clearUpdateRanges();
  }
  const p = journey.at(0.5);
  camera.position.set(p.x, journey.deck(0.5) + 0.024, p.z);
  camera.updateMatrixWorld(true);
  tile.onBeforeRender(...args);
  assert.ok(g.drawRange.count > 0 && g.drawRange.count < index.count);
  upload();
  tile.onAfterRender(...args);
  assert.notEqual(gpu[0], source[0]);
  const old = index.version;
  focusTerrain(journey.deck, journey.at(0.68));
  assert.ok(index.version > old, "crossed a cell");
  delete camera.userData.road;
  tile.onBeforeRender(...args);
  assert.equal(g.drawRange.count, Infinity);
  upload();
  assert.ok(
    gpu.every((i, k) => i === source[k]),
    "GPU still shows the old crop",
  );
  tile.onAfterRender(...args);
});
