import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { fixtureMaterials, furnish } from "../drive/furniture.ts";
import { Batch } from "../drive/palm.ts";
import { night } from "../drive/day-cycle.ts";

const cabinet = {
  kind: "自販機", x: 0, y: 0, z: 0, yaw: 0, range: 1, surfaceY: 0, near: true,
  directed: true, features: 0, seed: 3, width: 1.14, depth: 0.79,
};
function compile(material) {
  const { vertexShader, fragmentShader } = T.ShaderLib.standard;
  const shader = { vertexShader, fragmentShader, uniforms: {} };
  material.onBeforeCompile(shader);
  return shader;
}

test("遠いベンチと空の街区は表示板を作らず、途中で中断しても他の旅程に影響しない", () => {
  const first = fixtureMaterials(() => {}, { value: 0 });
  const second = fixtureMaterials(() => {}, { value: 0 });
  const plain = first.trim(0), other = second.trim(0);
  assert.equal(plain.customProgramCacheKey(), other.customProgramCacheKey());
  assert.equal(first.owns(other), false);
  let released = 0;
  plain.addEventListener("dispose", () => released++);
  const fixed = new T.Group();
  for (const placed of [[], [{ ...cabinet, kind: "ベンチ", near: false }]])
    furnish(placed, fixed, new Batch(), [], () => assert.fail("遠い表示板"));
  assert.equal(fixed.children.length, 0);
  assert.throws(() =>
    furnish([cabinet], fixed, new Batch(), [], () => { throw new Error("中断"); }),
    /中断/,
  );
  first.dispose();
  first.dispose();
  assert.equal(released, 1);
  assert.equal(first.owns(plain), false);
  assert.throws(() => first.trim(0), /disposed/);
  assert.throws(() => first.panels(), /disposed/);
  assert.equal(second.trim(0), other);
  second.dispose();
});

test("連続した街区で設備二種と表示板だけを再利用し、天候・夜間と画像の更新を保つ", async (t) => {
  const images = [];
  for (const [key, value] of Object.entries({
    document: { createElement: () => ({ getContext: () => ({ fillRect() {} }) }) },
    Image: class {
      decode() {
        return new Promise((resolve, reject) => images.push({ img: this, resolve, reject }));
      }
    },
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => original
      ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  }
  let redraws = 0;
  const wet = { value: 0 }, finishes = fixtureMaterials(() => redraws++, wet);
  const plain = finishes.trim(0);
  assert.equal(images.length, 0);
  const split = finishes.trim(1), panels = finishes.panels();
  const materials = [plain, split, panels];
  assert.equal(new Set(materials.map(m => m.customProgramCacheKey())).size, 3);
  const released = [0, 0, 0];
  materials.forEach((m, i) => m.addEventListener("dispose", () => released[i]++));
  const service = compile(split), display = compile(panels);
  assert.ok(!compile(plain).uniforms.housing);
  assert.equal(display.uniforms.afterDark, night);
  assert.equal(display.uniforms.wetFixture, wet);
  assert.equal(service.uniforms.wetUnit, wet);
  const housing = service.uniforms.housing.value, map = panels.map;
  assert.equal(images.length, 2);
  images[0].resolve();
  images[1].reject(new Error("offline"));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(redraws, 2);
  assert.equal(housing.image, images[0].img);
  assert.equal(map.image.width, 8);
  wet.value = 0.7;
  let previous;
  for (let i = 0; i < 72; i++) {
    const fixed = new T.Group(), trim = new Batch();
    const info = furnish([{ ...cabinet, x: i, near: !!(i % 2) }], fixed, trim, [], finishes.panels);
    const units = i % 3 ? i : 0;
    const serviceMesh = trim.mesh(finishes.trim(units), fixed);
    const screen = fixed.children[0];
    assert.equal(info.drinkCabinets, 1);
    assert.equal(screen.material, panels);
    assert.equal(screen.material.map, map);
    assert.equal(serviceMesh.material, units ? split : plain);
    assert.notEqual(screen.geometry, previous);
    previous = screen.geometry;
    for (const part of fixed.children) {
      assert.ok(finishes.owns(part.material));
      part.geometry.dispose();
    }
  }
  assert.equal(service.uniforms.wetUnit.value, 0.7);
  assert.equal(display.uniforms.wetFixture.value, 0.7);
  assert.deepEqual(released, [0, 0, 0]);
  for (const image of [housing, map])
    image.addEventListener("dispose", () => assert.fail("共有画像"));
  finishes.dispose();
  finishes.dispose();
  assert.deepEqual(released, [1, 1, 1]);
});
