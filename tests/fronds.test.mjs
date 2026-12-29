import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { palmGeometry } from "../drive/palm-fronds.ts";
import { night } from "../drive/day-cycle.ts";
import { breeze, nextGust } from "../drive/breeze.ts";
function tree(seed = 4921) {
  return palmGeometry(
    () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646,
  );
}
test("ヤシの小葉は中肋から広がり、枝先・葉先を遠景と影でも共用する", () => {
  const g = tree(),
    copy = tree();
  const { fine, proxy } = g.userData;
  const { uv, position, normal, color } = g.attributes;
  assert.deepEqual(position.array, copy.attributes.position.array);
  assert.equal(g.index.count, fine + proxy);
  assert.ok(fine / 3 <= 5700 && proxy / 3 <= 2600 && proxy < fine * 0.51);
  for (const a of [position, normal, uv, color])
    assert.ok(a.count === position.count && a.array.every(Number.isFinite));
  const far = new Set(g.index.array.subarray(fine));
  const near = new Set(g.index.array.subarray(0, fine));
  let tips = 0;
  for (let i = 0; i < position.count; i++) {
    assert.ok(near.has(i));
    if (uv.getY(i) === -2) {
      assert.ok(far.has(i));
      tips++;
    }
  }
  assert.ok(tips > 1300 && tips < 1600);
  assert.ok(Math.max(...g.index.array) < position.count);
});
test("最小の街路樹も風で葉が顔にかからない高さに保ち、裾は土に入る", () => {
  for (const seed of [4921, 41, 2026, 2027, 2028, 5891, 70005, 167801, 39]) {
    const g = tree(seed);
    const { position: p, uv } = g.attributes;
    g.computeBoundingBox();
    assert.ok(
      g.boundingBox.min.y < 0 &&
        g.boundingBox.max.y < 8 &&
        g.boundingBox.max.y > 7,
    );
    for (let i = 0; i < p.count; i++) {
      if (uv.getY(i) >= 0) continue;
      // Simultaneous down gust, tilt and anisotropic instance scale.
      const radius = Math.hypot(p.getX(i), p.getZ(i));
      const h = p.getY(i) - 0.19 - 0.071 * 1.85;
      assert.ok(h * 0.76 > 2.07);
      assert.ok(
        (0.999 * h - (radius * 1.04 + 0.16) * 0.044 * 1.15) * 0.79 > 2.1,
      );
    }
  }
});
test("ヤシは遠景と影だけを軽量化し、風と雨の変形は同じ時刻で進む", () => {
  const g = tree(),
    mat = new T.MeshStandardMaterial(),
    mesh = new T.InstancedMesh(g, mat, 2);
  const { fine, proxy } = g.userData;
  breeze(mesh, "palm");
  const sample = (m) => {
    const s = {
      uniforms: {},
      vertexShader: "#include <begin_vertex>",
      fragmentShader: T.ShaderLib.standard.fragmentShader,
    };
    m.onBeforeCompile(s, {});
    return s;
  };
  const depth = sample(mesh.customDepthMaterial),
    colour = sample(mat);
  assert.equal(depth.vertexShader, colour.vertexShader);
  assert.match(depth.vertexShader, /float frond=/);
  for (const u of ["windSpan", "windTime", "gust"])
    assert.equal(depth.uniforms[u], colour.uniforms[u]);
  nextGust(0.5, true);
  assert.ok(depth.uniforms.gust.value > 1);
  nextGust(0, false);
  assert.equal(depth.uniforms.gust.value, 1);
  mesh.userData.projectedSize(50);
  mesh.onBeforeRender();
  assert.deepEqual(g.drawRange, { start: fine, count: proxy });
  mesh.onAfterRender();
  mesh.userData.projectedSize(160);
  mesh.onBeforeRender();
  assert.deepEqual(g.drawRange, { start: 0, count: fine });
  mesh.onBeforeShadow();
  assert.deepEqual(g.drawRange, { start: fine, count: proxy });
  mesh.onAfterShadow();
  assert.deepEqual(g.drawRange, { start: 0, count: fine });
  mesh.dispose();
  g.dispose();
  mat.dispose();
});

test("樹冠の中心と明暗は葉の位置に従い、風の影に色用の処理を持ち込まない", () => {
  for (const points of [
    [-8, 6, -8, 4, 10, 16, 3, 7, 9],
    [4, 7, 9, 4, 7, 9, 4, 7, 9],
  ]) {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(points, 3));
    const base = new T.MeshStandardMaterial({ alphaTest: 0.32 });
    const inst = new T.InstancedMesh(g, base, 1);
    breeze(inst, "leaf");
    const run = (m) => {
      const { fragmentShader, vertexShader } = T.ShaderLib.lambert;
      const s = { uniforms: {}, vertexShader, fragmentShader };
      m.onBeforeCompile(s, {});
      return s;
    };
    const color = run(inst.material),
      depth = run(inst.customDepthMaterial);
    assert.deepEqual(
      color.uniforms.leafPivot.value.toArray(),
      g.boundingBox.getCenter(new T.Vector3()).toArray(),
    );
    assert.ok(color.uniforms.leafScale.value.toArray().every(Number.isFinite));
    assert.equal(color.uniforms.leafNight, night);
    assert.ok(color.vertexShader.includes("leafPivot"));
    assert.ok(color.fragmentShader.includes("radialLeaf"));
    assert.equal(
      color.fragmentShader.match(/uniform float leafNight/g).length,
      1,
    );
    assert.equal(inst.material.alphaTest, 0.32);
    assert.equal(color.uniforms.windSpan, depth.uniforms.windSpan);
    assert.ok(!depth.fragmentShader.includes("leafNight"));
    assert.ok(!depth.vertexShader.includes("leafPivot"));
    assert.equal(depth.uniforms.leafNight, undefined);
    inst.dispose();
    base.dispose();
    g.dispose();
  }
});
