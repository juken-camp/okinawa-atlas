import { test } from "node:test";
import assert from "node:assert/strict";
import { BufferGeometry, PlaneGeometry, Vector3, Euler } from "three";
import { readFileSync } from "node:fs";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { modelParts } from "../drive/model-parts.ts";
import { parkedPose, tyreContacts } from "../drive/parked-pose.ts";
import { readLand } from "../drive/land-contact.ts";
import { streetGrid } from "../drive/verge.ts";

function notched() {
  const grid = new PlaneGeometry(3, 4, 2, 2);
  const p = grid.getAttribute("position");
  // Non-conforming terrain. One raised vertex cannot be interpolated
  // bilinearly across the entire cell.
  for (let j = 0; j <= 2; j++) {
    for (let i = 0; i <= 2; i++)
      p.setXYZ(
        j * 3 + i,
        [0, 0.25, 3][i],
        i === 1 && j === 1 ? 1 : 0,
        [0, 1, 4][j],
      );
  }
  return grid;
}
test("敷地の高さは地形の三角形の対角線・端・負座標で一致する", () => {
  const grid = notched();
  const sample = readLand(grid, -2048, 1792);
  const y = (x, z) => sample((x - 2048) * 69, (z + 1792) * 69);
  assert.equal(y(0, 0), 0);
  assert.equal(y(0.125, 0.5), 0);
  assert.equal(y(0.1875, 0.75), 34.5);
  assert.equal(y(0.25, 1), 69);
  assert.equal(y(3, 4), 0);
  assert.equal(y(3, 0.5), 0);
  assert.equal(y(0.25, 2.5), 34.5);
  assert.equal(y(-0.0005, 0), undefined);
  assert.equal(y(3, 4.0001), undefined);
  assert.equal(y(NaN, 4), undefined);
  grid.setIndex([0, 3, 1]);
  assert.equal(
    y(0.1875, 0.75),
    34.5,
    "カメラの描画範囲の変更は高さに影響しない",
  );
  grid.dispose();
});

test("地形データが未着・不正・違う形式なら高さを推定しない", () => {
  assert.equal(readLand(new BufferGeometry(), 0, 0), undefined);
  const g = notched();
  g.getAttribute("position").setY(4, NaN);
  assert.equal(readLand(g, 0, 0)(0.25 * 69, 69), undefined);
  g.getAttribute("position").setX(2, 0);
  assert.equal(readLand(g, 0, 0), undefined);
  g.dispose();
  const h = notched();
  h.setIndex(null);
  assert.equal(readLand(h, 0, 0), undefined);
  h.dispose();
});

test("既存の地形を動かさず、不等間隔の格子の斜面で重心と頂点を復元する", () => {
  const height = (x, z) => 0.37 + 0.013 * (x + 64) + 0.19 * Math.sin(z - 0.13);
  const tile = streetGrid(-128, 0, -64, 64, height, {
    at: (t) => new Vector3(-66 + t * 4, 0.24, 64 + Math.sin(3 * t) * 0.33),
    deck: (t) => 0.21 + 0.06 * t,
    t: 0.5,
    length: 280,
  });
  const index = tile.index.array,
    pos = tile.getAttribute("position");
  const orig = pos.array.slice(),
    order = index.slice();
  const y = readLand(tile, -128, 0);
  let seen = 0,
    steep = 0;
  for (let i = 0; i < index.length; i += 3 * 53) {
    const a = index[i],
      b = index[i + 1],
      c = index[i + 2];
    const p = (k) => new Vector3().fromBufferAttribute(pos, k);
    const pt = p(a)
      .multiplyScalar(0.24)
      .addScaledVector(p(b), 0.31)
      .addScaledVector(p(c), 0.45);
    const actual = y((pt.x - 128) * 69, pt.z * 69);
    assert.ok(Number.isFinite(actual) && Math.abs(actual - pt.y * 69) < 1e-8);
    assert.ok(
      Math.abs(y((p(a).x - 128) * 69, p(a).z * 69) - p(a).y * 69) < 1e-8,
    );
    if (height(pt.x - 128, pt.z) * 69 - actual > 0.1) steep++;
    seen++;
  }
  assert.ok(seen > 200 && steep > 0);
  assert.deepEqual(pos.array, orig);
  assert.deepEqual(tile.index.array, order);
  tile.dispose();
});
test("地形の区画内で三角形の提出順が変わってもセル内の対角線を使い、後から変更された高さを読む", () => {
  const grid = notched();
  const old = grid.index.array;
  grid.setIndex([...old.slice(-6), ...old.slice(0, -6)]);
  const sample = readLand(grid, 0, 0);
  assert.equal(sample(0.25 * 69, 69), 69);
  grid.getAttribute("position").setY(4, 2);
  assert.equal(sample(0.25 * 69, 69), 138);
  grid.index.setX(1, 5);
  assert.equal(readLand(grid, 0, 0), undefined);
  grid.dispose();
});

test("駐車姿勢は傾きと向きが変わっても実モデルの四輪を地表に付ける", async () => {
  const x = -186.553,
    z = 93.214;
  for (const [type, height] of [
    ["hatch", 1.54],
    ["kei", 1.79],
  ]) {
    const buf = Uint8Array.from(
      readFileSync("public/street/" + type + ".glb"),
    ).buffer;
    const { scene } = await new GLTFLoader().parseAsync(buf, "./");
    const wheels = modelParts(scene).filter(
      (p) => p.mesh.material.name === "Tyre" && p.hub,
    );
    const samples = tyreContacts(type);
    assert.equal(wheels.length, 2);
    for (const angle of [0, 0.495, 1.4, 2.194, Math.PI, -2.45]) {
      const support = (u, v) => 32.71 + 0.043 * (u - x) - 0.033 * (v - z);
      const pose = parkedPose(type, x, z, angle, support);
      const turn = new Euler(pose.pitch, angle, pose.roll, "YXZ");
      const low = [Infinity, Infinity, Infinity, Infinity];
      for (const { mesh, base, hub, steering } of wheels) {
        const g = mesh.geometry;
        for (let i = 0; i < g.index.count; i++) {
          const vertex = new Vector3()
            .fromBufferAttribute(g.getAttribute("position"), g.index.getX(i))
            .applyMatrix4(base)
            .multiplyScalar(height);
          for (const flip of steering ? [false, true] : [false]) {
            const p = vertex.clone();
            if (flip) {
              p.x = -p.x;
              p.z = 2 * hub.z * height - p.z;
            }
            const k = (p.z < 0 ? 0 : 2) + (p.x > 0 ? 0 : 1);
            const [a, b] = samples[k];
            if (p.y < 0.005) {
              assert.ok(Math.abs(p.x - a) < 0.115);
              assert.ok(Math.abs(p.z - b) < 0.065);
            }
            p.applyEuler(turn);
            low[k] = Math.min(low[k], p.y + pose.y - support(p.x + x, p.z + z));
          }
        }
      }
      for (const gap of low)
        assert.ok(Math.abs(gap) < 0.004, type + " " + angle + " " + gap);
    }
    assert.equal(
      parkedPose(type, 0, 0, 0, () => NaN),
      undefined,
    );
    assert.equal(
      parkedPose(type, 0, 0, 0, (x, z) => 0.031 * x * z),
      undefined,
    );
    assert.equal(
      parkedPose(type, 0, 0, 0, (x, z) => (Math.abs(z) < 0.21 ? 0.14 : 0)),
      undefined,
    );
    assert.equal(
      parkedPose(type, 0, 0, 0, (x, z) => 0.13 * z),
      undefined,
    );
  }
});
