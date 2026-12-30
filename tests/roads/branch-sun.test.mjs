import { test } from "node:test";
import assert from "node:assert/strict";
import { ShaderChunk, ShaderLib } from "three";
import { runModel, segment } from "../../scripts/roads/model.mjs";

for (const walking of [false, true])
  test(`${walking ? "徒歩" : "車"}の脇道が頂点法線のない路面でも太陽の影を受ける`, async () => {
    const original = ShaderLib.standard;
    const prior = original.vertexShader;
    await runModel({
      walking,
      rows: [segment(6, -45, 0, 45, 0), segment(9, 0, -32, 0, 32)],
      async inspect({ scene, update }) {
        await update(0.5);
        const mesh = scene.children.find(
          (m) => m.geometry?.attributes.carriage,
        );
        assert.ok(mesh.receiveShadow && mesh.material.flatShading);
        assert.ok(mesh.geometry.attributes.position.count > 0);
        assert.equal(mesh.geometry.attributes.normal, undefined);
        const shader = { ...original, uniforms: {} };
        mesh.material.onBeforeCompile(shader);
        const v = shader.vertexShader;
        const assignment = "transformedNormal=normalMatrix*vec3(0.,1.,0.);";
        assert.ok(
          v.indexOf(assignment) > v.indexOf("#include <normal_vertex>"),
        );
        assert.ok(
          v.indexOf(assignment) < v.indexOf("#include <shadowmap_vertex>"),
        );
        assert.equal(v.split("#include <shadowmap_vertex>").length, 2);
        assert.match(
          ShaderChunk.shadowmap_vertex,
          /inverseTransformDirection\(\s*transformedNormal/,
        );
        assert.ok(
          shader.fragmentShader.includes("#include <lights_fragment_begin>"),
        );
        assert.ok(
          shader.fragmentShader.includes("#include <shadowmap_pars_fragment>"),
        );
        assert.equal(original.vertexShader, prior);
      },
    });
  });
