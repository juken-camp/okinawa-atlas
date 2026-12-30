import { test } from "node:test";
import assert from "node:assert/strict";
import { DataArrayTexture, DataTexture } from "three";
import { concrete, concreteSamplers } from "../../drive/roads/concrete.ts";

test("新しい地表の色と法線が揃えば平面画像を要求せず同じ区画を直接参照する", () => {
  const legacy = {
    get value() {
      throw Error("unused texture allocated");
    },
  };
  const uniform = {
    value: new DataArrayTexture(new Uint8Array(4 * 4 * 4 * 4), 4, 4, 4),
  };
  const shader = concreteSamplers({
    soilColourLayers: uniform,
    soilNormalLayers: uniform,
    soilColour: legacy,
    soilNormal: legacy,
  });
  assert.match(shader, /sampler2DArray\s+soilColourLayers,soilNormalLayers/);
  assert.doesNotMatch(shader, /\bsoil(?:Colour|Normal)\b/);
  assert.equal(
    (shader.match(/vec3\(\(p\)\*2\.-vec2\(0\.,1\.\),2\.\)/g) ?? []).length,
    2,
  );
  assert.doesNotMatch(concrete, /\bsoil(?:Colour|Normal)\b/);
});

test("元の2×2地表と不完全な組では従来の両サンプラーを維持する", () => {
  const flat = { value: new DataTexture(new Uint8Array(16), 2, 2) },
    slices = { value: new DataArrayTexture(new Uint8Array(16), 1, 1, 4) };
  for (const extra of [
    {},
    { soilColourLayers: slices },
    { soilNormalLayers: slices, soilColourLayers: flat },
  ]) {
    const shader = concreteSamplers({
      soilColour: flat,
      soilNormal: flat,
      ...extra,
    });
    assert.match(shader, /uniform sampler2D soilColour,soilNormal;/);
    assert.doesNotMatch(shader, /sampler2DArray/);
  }
});
