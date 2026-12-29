import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { movingMirrors, movingGlass } from "../drive/window-motion.ts";
import { pedestrians } from "../drive/pedestrians.ts";

const entries = (s) =>
  Array.from({ length: s.count.value }, (_, i) =>
    Array.from(s.data.subarray(i * 8, i * 8 + 8)),
  );
const near = (x, y) => assert.ok(Math.abs(x - y) < 0.0001, x + " != " + y);

test("反射の座標をカメラ相対のメートルで送り、同じ車種なら近い６台だけを残す", () => {
  const s = movingMirrors();
  s.begin(14123.25, 30, -9993);
  for (const i of [36, 7, 1, 4, 9, 3, 8, 6, 1.375, 25]) {
    s.add(14123.25 + i, 31, -9993, 2, Math.PI * 0.5, 0.02, 0xfffee8, 1.65);
  }
  const rows = entries(s).sort((a, b) => a[0] - b[0]);
  assert.deepEqual(
    rows.map((a) => a[0]),
    [1, 1.375, 3, 4, 6, 7],
  );
  assert.equal(s.data.byteLength, 192);
  for (const r of rows) {
    assert.deepEqual(r.slice(1, 4), [1, 0, 2]);
    near(r[4], Math.PI * 0.5);
    near(r[5], 0.02);
    assert.equal(r[6], 0xfffee8);
    near(r[7], 1.65);
  }
  const ref = s.data;
  s.begin(0, 0, 0);
  assert.equal(s.count.value, 0);
  assert.equal(ref, s.data);
  const valid = [0, 0, 0, 0, 0, 0, 0, 1.82];
  for (const [i, x] of [
    [0, NaN],
    [1, 11],
    [2, 35],
    [3, 7],
    [3, -1],
    [3, 0.75],
    [4, Infinity],
    [5, NaN],
    [6, -1],
    [6, 0x1000000],
    [7, 0],
  ]) {
    const a = [...valid];
    a[i] = x;
    s.add(...a);
  }
  assert.equal(s.count.value, 0);
  s.add(...valid);
  assert.equal(s.count.value, 1);
});

test("歩行者の向き・足元・服色・補間中の歩幅は本体のモデルと一致する", () => {
  const s = movingMirrors();
  s.begin(-822, 4, 1412);
  const body = gunzipSync(readFileSync("public/kokusai/walkers.bin"));
  const scene = new T.Group();
  const states = [];
  const step = pedestrians(
    scene,
    () => 0,
    () => 0,
    () => true,
    new T.MeshBasicMaterial(),
    {
      body: body.buffer.slice(
        body.byteOffset,
        body.byteOffset + body.byteLength,
      ),
      shadows: [],
    },
    Array.from({ length: 4 }, () => new T.Texture()),
    (model, phase, matrix, color) => {
      if (states.length >= 6) return;
      states.push([model, phase, matrix.clone(), color.clone()]);
      s.walker(model, phase, matrix, color, -830, 1415);
    },
  );
  const prior = Object.getOwnPropertyDescriptor(globalThis, "innerWidth");
  try {
    Object.defineProperty(globalThis, "innerWidth", {
      value: 900,
      configurable: true,
    });
    step(
      130,
      5.865,
      (_s, side, dir, i) => ({
        x: 8 + side * 3.8,
        z: -i % 6,
        y: 5,
        yaw: dir * Math.PI * 0.56,
        slopeX: 0.034,
        slopeZ: 0.046,
      }),
      8,
    );
  } finally {
    if (prior) Object.defineProperty(globalThis, "innerWidth", prior);
    else delete globalThis.innerWidth;
  }
  assert.ok(states.length > 0);
  assert.equal(s.count.value, states.length);
  const actors = scene.children.filter(
    (c) => c.geometry?.morphAttributes.position?.length,
  );
  const cursor = actors.map(() => 0);
  for (const [i, [model, phase, m, c]] of states.entries()) {
    const a = actors[model],
      j = cursor[model]++;
    const row = entries(s)[i],
      pose = new T.Matrix4(),
      tint = new T.Color();
    a.getMatrixAt(j, pose);
    a.getColorAt(j, tint);
    pose.elements.forEach((v, k) => near(v, m.elements[k]));
    assert.equal(row[6], c.getHex());
    assert.equal(row[6], tint.getHex());
    near(row[0], pose.elements[12] - 8);
    near(row[1], pose.elements[13] - 4);
    near(row[2], pose.elements[14] + 3);
    near(row[3], 3 + model);
    near(row[4], Math.atan2(pose.elements[8], pose.elements[10]));
    near(row[5], phase);
    near(row[7], pose.elements[5]);
    const weights = new T.Mesh(a.geometry);
    a.getMorphAt(j, weights);
    const lo = Math.floor(phase);
    near(weights.morphTargetInfluences[lo], 1 + lo - phase);
    near(weights.morphTargetInfluences[(lo + 1) % 12], phase - lo);
  }
});

test("窓用の人・車は樹木と同じテクスチャを使い、画像欠落時は無効になる", () => {
  const shader = { fragmentShader: "uniform float treeCount;", uniforms: {} };
  movingGlass(shader);
  assert.equal(shader.uniforms.motionViews.value.length, 6 * 8);
  assert.doesNotMatch(shader.fragmentShader, /uniform .*sampler/);
  assert.match(
    shader.fragmentShader,
    /textureSize\(speciesImages,0\)\.y!=1296/,
  );
  const pack = readFileSync("public/street/reflection-views.webp");
  assert.equal(pack.subarray(12, 16).toString(), "VP8X");
  assert.equal(1 + pack.readUIntLE(24, 3), 384);
  assert.equal(1 + pack.readUIntLE(27, 3), 1296);
  assert.ok(pack.length <= 160 * 1024);
});

test("画面上で大きく映る車を残し、７番目が追い付いたときだけ境界をぼかす", () => {
  const rows = [...[3, 4, 5, 6, 7, 8, 10].map((d) => [d, 4]), [12, 0], [28, 1]];
  for (const loop of [
    rows,
    [...rows].reverse(),
    rows.slice(4).concat(rows.slice(0, 4)),
  ]) {
    const s = movingMirrors();
    s.begin(0, 0, 0);
    for (const [d, k] of loop) s.add(d, 0, 0, k, 0, 0, 0, 1);
    assert.deepEqual(
      entries(s)
        .map((a) => a[0])
        .sort((a, b) => a - b),
      [3, 4, 5, 6, 7, 12],
    );
    near(s.cutoff.value, 1 / 64);
    s.begin(0, 0, 0);
    assert.equal(s.cutoff.value, 0);
  }
});
