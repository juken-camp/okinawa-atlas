import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { modelParts } from "../drive/model-parts.ts";
import { readSilhouettes, attachSilhouette } from "../drive/silhouette.ts";
import { fitWheels } from "../drive/wheels.ts";

const bytes = (name) =>
  Uint8Array.from(readFileSync("public/street/" + name)).buffer;
const levels = readSilhouettes(bytes("silhouettes.bin"));
const count = (g) => Math.min(g.drawRange.count, g.index.count);
const fullIndex = (g) => g.index.array.subarray(0, count(g));
const vertices = ({ mesh, base }) =>
  Array.from({ length: mesh.geometry.attributes.position.count }, (_, i) =>
    new T.Vector3()
      .fromBufferAttribute(mesh.geometry.attributes.position, i)
      .applyMatrix4(base),
  );
function shoulder(part) {
  const shader = { ...T.ShaderLib.standard, uniforms: {} };
  part.mesh.material.onBeforeCompile(shader);
  return shader.uniforms.shoulderSpread.value
    .clone()
    .applyMatrix3(new T.Matrix3().setFromMatrix4(part.base));
}
async function car(name, h, streams = levels) {
  const { scene } = await new GLTFLoader().parseAsync(bytes(name + ".glb"), "");
  const parts = modelParts(scene);
  const original = parts.map((p) => {
    const { geometry: g, material: m } = p.mesh;
    p.lod = attachSilhouette(
      g,
      streams,
      p.hub ? 16 : m.name === "Paint" ? 56 : 30,
    );
    return {
      hub: p.hub?.clone(),
      full: count(g),
      shadow: g.index.array.slice(count(g)),
      part: m.name,
    };
  });
  fitWheels(parts, "street/" + name);
  const front = parts.find(
    (p) => p.steering && p.mesh.material.name === "Tyre",
  );
  return { name, h, parts, original, front };
}
const fleet = await Promise.all([
  car("kei", 1.82),
  car("taxi", 1.65),
  car("hatch", 1.54),
]);

test("車の足回りは描画数と詳細面を増やさず、遠景・影のインデックスと車軸を維持する", () => {
  for (const { name, parts, original } of fleet) {
    assert.equal(parts.length, original.length);
    let before = 0,
      after = 0;
    for (const [i, p] of parts.entries()) {
      const source = original[i],
        { geometry: g, material: m } = p.mesh;
      const full = count(g),
        copies = p.steering ? 2 : 1;
      before += source.full * copies;
      after += full * copies;
      assert.equal(m.name, source.part);
      assert.deepEqual(p.hub, source.hub);
      assert.deepEqual(g.index.array.slice(full), source.shadow);
      assert.ok(g.index.array.every((j) => j < g.attributes.position.count));
      for (const a of Object.values(g.attributes)) {
        assert.equal(a.count, g.attributes.position.count);
        assert.ok(a.array.every(Number.isFinite));
      }
      if (!p.lod) continue;
      const inst = new T.InstancedMesh(g, m, 2);
      p.lod(inst);
      inst.userData.projectedSize(2);
      inst.onBeforeRender();
      assert.deepEqual(g.drawRange, {
        start: full,
        count: source.shadow.length,
      });
      inst.onAfterRender();
      inst.userData.projectedSize(170);
      inst.onBeforeRender();
      assert.deepEqual(g.drawRange, { start: 0, count: full });
      inst.onBeforeShadow();
      assert.deepEqual(g.drawRange, {
        start: full,
        count: source.shadow.length,
      });
      inst.onAfterShadow();
      assert.deepEqual(g.drawRange, { start: 0, count: full });
      inst.dispose();
    }
    assert.ok(after <= before && after > before * 0.95, name);
  }
});

test("最大操舵でも前輪のスポークとタイヤ外面が車体の側板に隠れない", () => {
  const ray = new T.Ray(new T.Vector3(), new T.Vector3(1, 0, 0)),
    hit = new T.Vector3();
  for (const { parts, front } of fleet) {
    const paint = parts.find((p) => p.mesh.material.name === "Paint");
    const points = vertices(paint),
      faces = fullIndex(paint.mesh.geometry);
    const triangles = [];
    for (let k = 0; k < faces.length; k += 3) {
      const a = points[faces[k]],
        b = points[faces[k + 1]],
        c = points[faces[k + 2]];
      if (
        Math.max(a.x, b.x, c.x) > 0 &&
        Math.min(a.z, b.z, c.z) < 0 &&
        Math.min(a.y, b.y, c.y) < front.hub.y * 2
      )
        triangles.push([a, b, c]);
    }
    assert.ok(triangles.length > 20);
    for (const p of parts.filter((p) => p.steering)) {
      const v = vertices(p),
        ids = [...new Set(fullIndex(p.mesh.geometry))].filter(
          (i) => v[i].x > front.hub.x + 0.006,
        );
      assert.ok(ids.length > 100);
      for (const angle of [-0.48, -0.23, 0, 0.23, 0.48]) {
        const yaw = new T.Matrix4().makeRotationY(angle);
        for (const i of ids) {
          ray.origin.copy(v[i]).sub(front.hub).applyMatrix4(yaw).add(front.hub);
          for (const [a, b, c] of triangles)
            if (ray.intersectTriangle(a, b, c, false, hit))
              assert.ok(hit.x - ray.origin.x < 0.00025);
        }
      }
    }
  }
});

test("全車種の左右のタイヤが一周を通して接地する", () => {
  for (const { name, h, parts } of fleet) {
    for (const p of parts.filter(
      (p) => p.hub && p.mesh.material.name === "Tyre",
    )) {
      const pts = vertices(p),
        hub = p.hub;
      for (const side of p.steering ? [1] : [-1, 1]) {
        const ids = [...new Set(fullIndex(p.mesh.geometry))].filter(
          (i) => pts[i].x * side > 0,
        );
        for (let step = 0; step < 96; step++) {
          const a = (step * Math.PI) / 48;
          let low = Infinity;
          for (const i of ids) {
            const v = pts[i];
            const y =
              hub.y + (v.y - hub.y) * Math.cos(a) - (v.z - hub.z) * Math.sin(a);
            low = Math.min(low, y * h);
          }
          assert.ok(low > -0.0001 && low < 0.0031, name + " " + low);
        }
      }
    }
  }
});

test("軽とタクシーは操舵とタイヤの回転を組み合わせても内張りに触れない", () => {
  for (const { name, h, parts, front } of fleet) {
    if (name === "hatch") continue;
    const hub = front.hub;
    const lining = parts.find((p) => !p.hub && p.mesh.material.name === "Tyre");
    // Trace the inside of the arch on the inboard side of the wheel.
    const lip = vertices(lining)
      .map((p) => p.sub(hub).divideScalar(hub.y))
      .filter(
        (p) =>
          p.x < -0.7 &&
          p.x > -0.8 &&
          p.y > -0.01 &&
          Math.hypot(p.y, p.z) > 1 &&
          Math.hypot(p.y, p.z) < 1.1,
      )
      .sort((a, b) => a.z - b.z);
    assert.ok(lip.length >= 12 && lip[0].z < -1 && lip.at(-1).z > 1);
    const pts = vertices(front),
      swell = shoulder(front).x / hub.y;
    for (const i of new Set(fullIndex(front.mesh.geometry))) {
      const p = pts[i].clone().sub(hub).divideScalar(hub.y);
      const r = Math.hypot(p.y, p.z),
        x = Math.abs(p.x) + swell;
      for (let j = 1; j < lip.length; ++j) {
        const a = lip[j - 1],
          b = lip[j];
        const normal = new T.Vector2(b.z - a.z, a.y - b.y).normalize();
        const outer = a.y * normal.x + a.z * normal.y;
        // For each steering angle the rotating point sweeps a circle.
        // Its furthest projection is x*s + r*sqrt(1-s²), where
        // s = |n_z * sin(steering)|. Include maximum tyre bulge.
        const s = Math.min(
          Math.abs(normal.y) * Math.sin(0.48),
          x / Math.hypot(r, x),
        );
        const extent = x * s + r * Math.sqrt(1 - s * s);
        assert.ok((outer - extent) * hub.y * h > 0.002, name);
      }
    }
  }
});

test("タイヤの幅と荷重による横方向のふくらみが前後左右で一致する", () => {
  for (const { name, h, parts, front } of fleet) {
    for (const p of parts.filter(
      (p) => p.hub && p.mesh.material.name === "Tyre",
    )) {
      const g = p.mesh.geometry,
        pts = vertices(p);
      const profile = g.attributes.tyreSection;
      assert.ok(profile && profile.count === pts.length);
      const spread = shoulder(p);
      assert.ok(Math.abs(spread.x * h - 0.0056) < 0.0004);
      assert.ok(Math.hypot(spread.y, spread.z) < 1e-7);
      for (const side of p.steering ? [1] : [-1, 1]) {
        const ids = [...new Set(fullIndex(g))].filter(
          (i) => pts[i].x * side > 0,
        );
        const x = ids.map((i) => pts[i].x);
        const width = (Math.max(...x) - Math.min(...x)) * h;
        if (name === "kei") assert.ok(width > 0.15 && width < 0.18);
        if (name === "taxi") assert.ok(width > 0.18 && width < 0.21);
        assert.ok(
          Math.abs(Math.max(...x) + Math.min(...x) - side * 2 * front.hub.x) *
            h <
            0.001,
        );
        assert.ok(ids.some((i) => side * profile.getW(i) > 0.8));
        for (const i of ids) {
          const r = Math.hypot(
            profile.getX(i),
            profile.getY(i),
            profile.getZ(i),
          );
          if (
            Math.hypot(pts[i].z - p.hub.z, pts[i].y - p.hub.y) >
            p.hub.y * 0.999
          )
            assert.ok(r > 0.994);
          if (r > 0.75 && r < 0.94)
            assert.equal(
              Math.sign(profile.getW(i)),
              Math.sign(pts[i].x - side * front.hub.x),
            );
        }
      }
    }
  }
});

test("軽量な影がなくても同じ詳細形状と接地位置を使う", async () => {
  const fallback = await car("kei", 1.82, new Map());
  for (const [i, p] of fallback.parts.entries()) {
    const actual = p.mesh.geometry,
      expected = fleet[0].parts[i].mesh.geometry;
    assert.deepEqual(fullIndex(actual), fullIndex(expected));
    assert.deepEqual(
      actual.attributes.position.array,
      expected.attributes.position.array,
    );
    assert.equal(p.lod, undefined);
  }
});
