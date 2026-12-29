import { test } from "node:test";
import assert from "node:assert/strict";
import { elevation, buildingSeed } from "../drive/elevations.ts";
import { appearance, combine, markSurvey } from "../drive/frontage.ts";

test("立面パネルの範囲、番地ごとの固定、外壁に作る入口は正面の１区画だけ", () => {
  const families = new Set();
  const corners = new Set();
  for (let n = 0; n < 600; n++) {
    const b = [4 + (n % 57), 2024 + n * 16, -8, 12, 24, 26, 4];
    combine([b], [1, [], [8 + (n % 8)], []]);
    const seed = buildingSeed(b);
    assert.equal(seed, buildingSeed([...b]));
    corners.add(seed);
    const style = appearance(b, seed);
    for (const face of [0, 1, 2]) {
      const width = face === 0 ? 4 + (n % 88) : face === 1 ? 7.42 : 1.3;
      const { id, layout, stories, span, projection, role, slabStep } =
        elevation(style, seed, face, width, b[0]);
      families.add(layout);
      assert.equal(Math.fround(id), id);
      assert.equal(Math.floor(id / 262144), layout);
      assert.equal(Math.floor(id / 512) % 8, role);
      assert.equal(id % 4, style.family);
      assert.ok(projection > 0 && projection < 0.85);
      assert.ok(span >= 1 && slabStep >= 1 && stories >= 1);
      if (role > 0 && role < 5) {
        assert.equal(face, 0);
        assert.equal(Math.floor(id / 4096) % 64, Math.floor(span / 2));
      }
      if (style.industrial || width < 2.7) assert.equal(layout, 5);
    }
  }
  assert.deepEqual([...families].sort(), [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(corners.size, 600);
});

test("PLATEAUの未収録地や行数不足の街区に測量由来のフラグを付けない", () => {
  const b = [12, 0, 0, 4, 6, 0, 7];
  for (const id of ["3499-1738", "3501-1738"]) {
    markSurvey(id, [b]);
    assert.equal(appearance(b, 0).plateau, false);
  }
});

import { Vector3 } from "three";
import { lightGrid, sunDirection } from "../drive/sun.ts";

test("日中と夕方の影の縁は微小な視点の移動で揺れず、奥行きを保つ", () => {
  const snap = lightGrid();
  for (const pilot of [false, true])
    for (const dusk of [false, true]) {
      const d = sunDirection(pilot, dusk);
      assert.ok(Math.abs(d.length() - 1) < 1e-9 && d.y > 0);
      const across = new Vector3(d.z, 0, -d.x).normalize();
      for (const samples of [512, 1024]) {
        const step = 1.12 / samples;
        const p = new Vector3(-383.13, 0.41, 1018.2);
        const target = snap(p.clone(), d, step);
        assert.ok(target.distanceTo(p) < step * 0.71);
        assert.ok(Math.abs(p.dot(d) - target.dot(d)) < 1e-8);
        const next = snap(
          target.clone().addScaledVector(across, step * 0.46),
          d,
          step,
        );
        assert.ok(next.distanceTo(target) < 1e-8);
        const moved = snap(
          target.clone().addScaledVector(across, step * 0.57),
          d,
          step,
        );
        assert.ok(Math.abs(moved.distanceTo(target) - step) < 1e-9);
      }
    }
});

import { readFileSync } from "node:fs";
test("近景樹２種の樹皮・陰影・透過葉と転送量、面数の予算", () => {
  let size = 0;
  for (const path of ["public/tree.glb", "public/kokusai/tree.glb"]) {
    const buf = readFileSync(path);
    size += buf.byteLength;
    assert.equal(buf.readUInt32LE(8), buf.byteLength);
    const d = JSON.parse(buf.toString("utf8", 20, 20 + buf.readUInt32LE(12)));
    let bark = 0,
      leaves = 0,
      total = 0;
    for (const mesh of d.meshes)
      for (const p of mesh.primitives) {
        const m = d.materials[p.material];
        const tri = d.accessors[p.indices].count / 3;
        total += tri;
        if (m.name.endsWith("leaves")) {
          assert.equal(m.alphaMode, "MASK");
          assert.ok(m.alphaCutoff >= 0.27 && m.alphaCutoff <= 0.5);
          leaves += tri;
        } else if (m.normalTexture) {
          assert.ok(
            m.occlusionTexture &&
              m.pbrMetallicRoughness.metallicRoughnessTexture,
          );
          bark += tri;
        }
      }
    assert.ok(bark >= 3800 && leaves >= 3000 && total <= 13500);
  }
  assert.ok(size <= 1450000);
});

import * as T from "three";
import { buildingView, shellRange } from "../drive/building-view.ts";

test("画面外の建物も影は残し、各パスで必要な棟だけを描き、上空から全棟に戻せる", () => {
  const rows = [],
    v = [];
  for (let k = 0; k < 5; k++) {
    const first = v.length / 3;
    v.push(k, 0, 0, k, 0.1, 0, k, 0.1, 0.1);
    rows.push(shellRange(v, first, 101, 255, k >= 2, k === 1));
  }
  const mesh = new T.Mesh(
    new T.BufferGeometry().setAttribute(
      "position",
      new T.Float32BufferAttribute(v, 3),
    ),
  );
  const g = mesh.geometry;
  const draw = () =>
    Array.from(
      g.index.array.slice(
        g.drawRange.start,
        g.drawRange.start + g.drawRange.count,
      ),
    );
  const scope = (min, max) => ({
    intersectsBox: (b) =>
      b.min.x >= 101 + min - 0.01 && b.max.x <= 101 + max + 0.01,
  });
  buildingView(mesh, rows);
  const frame = mesh.userData.buildingView;
  frame(scope(1, 3), scope(2, 4));
  assert.deepEqual(draw(), [6, 7, 8, 9, 10, 11, 3, 4, 5]);
  assert.equal(mesh.userData.plateauCount, 2);
  assert.equal(mesh.userData.schoolCount, 1);
  mesh.onBeforeShadow();
  assert.deepEqual(draw(), [12, 13, 14, 6, 7, 8, 9, 10, 11]);
  mesh.onAfterShadow();
  assert.deepEqual(draw(), [6, 7, 8, 9, 10, 11, 3, 4, 5]);
  const version = g.index.version;
  frame(scope(1, 3), scope(2, 4));
  assert.equal(g.index.version, version);
  frame(scope(8, 12));
  assert.equal(g.drawRange.count, 0);
  frame(scope(0, 4));
  assert.deepEqual(
    draw(),
    Array.from({ length: 15 }, (_, i) => i),
  );
  assert.equal(mesh.userData.plateauCount, 3);
  mesh.onBeforeShadow();
  assert.equal(g.drawRange.count, 0);
  mesh.onAfterShadow();
  assert.equal(g.drawRange.count, 15);
});

import { terrainView } from "../drive/terrain-view.ts";
import { instanceView } from "../drive/instance-view.ts";
import { readCasts, pedestrians } from "../drive/pedestrians.ts";
import { gunzipSync } from "node:zlib";

test("地形は視錐台の縁で画素を失わず、カメラを戻すと全インデックスの順序まで一致", () => {
  const g = new T.PlaneGeometry(90, 120, 94, 178).rotateX(-Math.PI / 2);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) p.setY(i, Math.sin(i * 0.18) * 0.64);
  const original = g.index.array.slice();
  const centre = new T.Vector3(-986, 0, 940);
  const cull = terrainView(g, centre.x, centre.z);
  const part = () => g.index.array.slice(0, g.drawRange.count);
  for (const angle of [0, 0.89, 1.6, 2.8, 4, 5.14]) {
    const camera = new T.PerspectiveCamera(62, 393 / 852, 0.14, 47);
    camera.position.copy(centre).add(new T.Vector3(8, 1.7, 0));
    camera.lookAt(
      camera.position
        .clone()
        .add(new T.Vector3(Math.cos(angle), -0.13, Math.sin(angle))),
    );
    camera.updateMatrixWorld();
    const eye = new T.Frustum().setFromProjectionMatrix(
      camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse),
    );
    cull(eye);
    assert.ok(
      g.drawRange.count > 0 && g.drawRange.count < original.length * 0.5,
    );
    const small = part();
    let k = 0;
    const b = new T.Box3(),
      pt = new T.Vector3();
    for (let i = 0; i < original.length; i += 3) {
      b.makeEmpty();
      for (let n = 0; n < 3; n++)
        b.expandByPoint(pt.fromBufferAttribute(p, original[i + n]));
      const kept =
        small[k] === original[i] &&
        small[k + 1] === original[i + 1] &&
        small[k + 2] === original[i + 2];
      if (eye.intersectsBox(b.translate(centre))) assert.ok(kept);
      if (kept) k += 3;
    }
    assert.equal(k, small.length);
    const version = g.index.version;
    cull(eye);
    assert.equal(version, g.index.version);
  }
  cull({ intersectsBox: () => false });
  assert.equal(g.drawRange.count, 0);
  cull({ intersectsBox: () => true });
  assert.deepEqual(part(), original);
});

test("人物本体は全解像度、影は同じ姿勢で軽量表示。補助ファイルが欠けても元の姿で描画", () => {
  const data = gunzipSync(readFileSync("public/kokusai/walkers.bin"));
  const body = data.buffer.slice(
    data.byteOffset,
    data.byteOffset + data.byteLength,
  );
  const c = readFileSync("public/kokusai/walker-shadows.bin");
  assert.ok(c.length < 30000);
  assert.deepEqual(
    readCasts(c.subarray(0, 80).buffer.slice(c.byteOffset, c.byteOffset + 80)),
    [],
  );
  const shadows = readCasts(
    c.buffer.slice(c.byteOffset, c.byteOffset + c.length),
  );
  assert.equal(shadows.length, 4);
  for (const use of [true, false]) {
    const scene = new T.Scene(),
      group = new T.Group();
    scene.add(group);
    const draw = pedestrians(
      group,
      () => 0,
      () => 0,
      () => false,
      new T.MeshBasicMaterial(),
      { body, shadows: use ? shadows : [] },
      Array.from({ length: 4 }, () => new T.Texture()),
    );
    globalThis.innerWidth = 390;
    try {
      assert.ok(draw(35, 5) > 5);
    } finally {
      delete globalThis.innerWidth;
    }
    const clip = instanceView();
    const cam = new T.PerspectiveCamera(72, 0.6, 0.1, 55);
    cam.position.set(0, 2, -28);
    const sun = new T.DirectionalLight();
    sun.position.set(1, 5, 0);
    sun.castShadow = true;
    scene.add(cam, sun, sun.target);
    scene.updateMatrixWorld(true);
    const actors = group.children.slice(0, 4);
    const original = actors.map((m) => [
      m.count,
      m.onBeforeShadow,
      m.morphTexture.image.data,
    ]);
    clip.start(scene, cam, sun);
    for (const actor of actors) {
      const g = actor.geometry;
      const total = () => Math.min(g.drawRange.count, g.index.count) / 3;
      const n = total();
      assert.ok(n >= 7800);
      actor.onBeforeShadow();
      if (use) assert.ok(total() >= 900 && total() < 1200);
      else assert.equal(total(), n);
      actor.onAfterShadow();
      assert.equal(total(), n);
    }
    clip.restore();
    actors.forEach((m, i) => {
      assert.equal(m.count, original[i][0]);
      assert.equal(m.onBeforeShadow, original[i][1]);
      assert.equal(m.morphTexture.image.data, original[i][2]);
    });
  }
});

test("地面の表示中に三角形の順序や標高を変えても同じ視点で欠落・残像を作らない", () => {
  // Keep this independent of the roads branch. Its producer can rebuild a
  // suffix of the input mesh on a turn or after late elevation data arrives.
  const g = new T.PlaneGeometry(96, 64, 96, 64).rotateX(-Math.PI / 2);
  const input = g.index,
    p = g.getAttribute("position");
  const source = input.array;
  const frustum = { intersectsBox: (b) => b.max.x > 25 && b.min.y < 1 };
  const cull = terrainView(g, 0, 0);
  const draw = () => g.index.array.slice(0, g.drawRange.count);
  const right = () => {
    const out = [];
    for (let k = 0; k < source.length; k += 144) {
      const chunk = source.subarray(k, k + 144);
      if (chunk.some((i) => p.getX(i) > 25 && p.getY(i) < 1))
        out.push(...chunk);
    }
    return Uint16Array.from(out);
  };
  cull(frustum);
  assert.deepEqual(draw(), right());
  const size = draw().length;
  assert.equal(size, 64 * 144);
  const version = g.index.version;
  cull(frustum);
  assert.equal(g.index.version, version);
  const a = source.length / 2;
  // Move each visible run in the changed half to a formerly hidden slot.
  for (let k = a; k < source.length; k += 4 * 144) {
    const hold = source.slice(k, k + 144);
    source.copyWithin(k, k + 432, k + 576);
    source.set(hold, k + 432);
  }
  input.addUpdateRange(a, source.length - a);
  input.needsUpdate = true;
  cull(frustum);
  assert.deepEqual(draw(), right());
  assert.equal(draw().length, size);
  assert.equal(input.updateRanges.length, 1);
  // Reorder selected faces without changing the bounds or visible bitset.
  const first = source.slice(a, a + 144);
  source.copyWithin(a, a + 6, a + 144);
  source.set(first.subarray(0, 6), a + 138);
  input.clearUpdateRanges();
  input.addUpdateRange(a, 144);
  input.needsUpdate = true;
  cull(frustum);
  assert.deepEqual(draw(), right());
  for (let i = 0; i < p.count; i++) p.setY(i, 4);
  p.needsUpdate = true;
  cull(frustum);
  assert.equal(draw().length, 0);
  for (let i = 0; i < p.count; i++) p.setY(i, 0);
  p.needsUpdate = true;
  cull(frustum);
  assert.deepEqual(draw(), right());
  // A complete reorder between frames must not discard the original stream.
  const picked = source.slice(0, a);
  source.copyWithin(0, a);
  source.set(picked, a);
  input.needsUpdate = true;
  input.needsUpdate = true;
  cull(frustum);
  assert.deepEqual(draw(), right());
  cull({ intersectsBox: () => true });
  assert.deepEqual(draw(), source);
});
