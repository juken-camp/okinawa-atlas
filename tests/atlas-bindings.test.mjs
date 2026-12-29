import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DataArrayTexture,
  NoColorSpace,
  SRGBColorSpace,
  ShaderLib,
  ShaderChunk,
} from "three";
import {
  soilBindings,
  soilAliases,
  flatUniform,
} from "../drive/atlas-bindings.ts";
import { receiveFacadeSun } from "../drive/receiver-plane.ts";

const atlas = (n, base = 0) =>
  new DataArrayTexture(
    Uint8Array.from({ length: n * n * 16 }, (_, i) => (base + i) % 256),
    n,
    n,
    4,
  );

test("地表の配列と2Dアトラスは別のGL資源。復号後も元の4区画をRGBA全バイトで照合", () => {
  const a = atlas(1),
    b = atlas(1, 80);
  a.colorSpace = SRGBColorSpace;
  const uniforms = soilBindings(a, b);
  assert.equal(uniforms.soilColourLayers.value, a);
  assert.equal(uniforms.soilNormalLayers.value, b);
  const c = uniforms.soilColour.value;
  const v = uniforms.soilNormal.value;
  assert.notEqual(c, a);
  assert.notEqual(v, b);
  assert.equal(c.isDataTexture, true);
  assert.equal(c.colorSpace, SRGBColorSpace);
  assert.equal(v.colorSpace, NoColorSpace);
  assert.deepEqual(c.image.data, a.image.data);
  assert.equal(c.flipY, false);
  assert.equal(v.flipY, false);
  const old = c.version;
  let frees = 0;
  c.addEventListener("dispose", () => frees++);
  for (const n of [2, 3, 384]) {
    const layer = atlas(n, 9 * n);
    a.image = layer.image;
    const tex = flatUniform(a).value;
    assert.equal(tex, c);
    assert.equal(c.image.width, n * 2);
    assert.equal(c.image.height, n * 2);
    for (let j = 0; j < 4; j++)
      for (let y = 0; y < n; y++) {
        const to = ((j >> 1) * n * 2 + y * 2 + (j % 2)) * 4 * n;
        const from = (j * n + y) * 4 * n;
        assert.deepEqual(
          c.image.data.subarray(to, to + n * 4),
          layer.image.data.subarray(from, from + n * 4),
        );
      }
  }
  assert.equal(c.version, old + 3);
  assert.equal(frees, 3);
  assert.equal(soilBindings(a, b).soilNormal.value, v);
  assert.equal(flatUniform(a), uniforms.soilColour);
  assert.equal(frees, 3);
});
test("配列だけのシェーダーは2Dを初期化しない。色・法線の公開名が実際の束縛と一致", () => {
  const a = atlas(1),
    b = atlas(1);
  Object.defineProperty(a, "image", {
    get: () => {
      throw Error("unused");
    },
  });
  const u = soilBindings(a, b);
  assert.deepEqual(
    [...soilAliases.matchAll(/#define (\w+) (\w+)/g)].map(([, k, v]) => [
      k,
      u[v].value === a,
    ]),
    [
      ["soilColour", true],
      ["soilNormal", false],
    ],
  );
  assert.throws(() => u.soilColour.value, /unused/);
  assert.throws(
    () => flatUniform(new DataArrayTexture(new Uint8Array(4), 1, 1, 1)).value,
    /Invalid/,
  );
});
test("壁面の全16タップに個別の深さを使い、既存の影のカーネルとマテリアルを保持", () => {
  const original = ShaderChunk.shadowmap_pars_fragment;
  const shader = receiveFacadeSun(ShaderLib.standard.fragmentShader);
  assert.equal(shader.split("dot(wallReceiverSlope").length - 1, 16);
  assert.ok(
    shader.indexOf("wallMap =") <
      shader.indexOf("#include <lights_fragment_begin>"),
  );
  assert.equal(
    shader.split("texture2DCompare(").length,
    original.split("texture2DCompare(").length,
  );
  assert.equal(original, ShaderChunk.shadowmap_pars_fragment);
  assert.ok(!original.includes("wallReceiverSlope"));
});
