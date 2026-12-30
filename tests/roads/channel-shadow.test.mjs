import test from "node:test";
import assert from "node:assert/strict";
import { MeshStandardMaterial, ShaderChunk } from "three";
import { channelColour } from "../../drive/roads/shore-paint.ts";

test("海面の太陽影だけを既存の投影範囲端で薄くする", () => {
  const mat = new MeshStandardMaterial();
  const attach = (flag) =>
    channelColour({ hasAttribute: (key) => flag && key === "channelWater" }, mat);
  assert.equal(attach(false), undefined);
  const base = mat.onBeforeCompile;
  const remove = attach(true);
  const shader = {
    vertexShader: "#include <begin_vertex>",
    fragmentShader:
      "water=mix(water,seaSide,tideCoverage);\n#include <lights_fragment_begin>",
  };
  mat.onBeforeCompile(shader);
  const glsl = shader.fragmentShader;
  assert.match(glsl, /vDirectionalShadowCoord\[ i \]/);
  assert.match(glsl, /seaClip\.xy *\/ *max\([^\n]*seaClip\.w/);
  assert.match(glsl, /directionalLightShadow\.shadowIntensity \*=/);
  assert.match(glsl, /channel\*water/);
  // Preserve the renderer's depth comparison and the entire spot/point path.
  const src = ShaderChunk.lights_fragment_begin;
  assert.ok(glsl.includes(src.slice(0, src.indexOf("DirectionalLightShadow"))));
  assert.equal(glsl.split("getShadow(").length, src.split("getShadow(").length);
  remove();
  assert.equal(mat.onBeforeCompile, base);
  mat.dispose();
});
