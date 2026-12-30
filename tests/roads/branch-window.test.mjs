import assert from "node:assert/strict";
import { test } from "node:test";
import { Frustum, Matrix4, PerspectiveCamera, Vector3 } from "three";
import { centre, runModel, segment } from "../../scripts/roads/model.mjs";

test("脇道の描画範囲を走行カメラだけに適用し、順序と全インデックスを復元する", async () => {
  const rows = Array.from({ length: 45 }, (_, i) =>
    segment(5, i * 3 - 66, -80, i * 3 - 66, 80),
  );
  await runModel({
    rows,
    inspect({ g, scene }) {
      const mesh = scene.children.find((o) => o.geometry?.attributes.carriage);
      const geo = mesh.geometry;
      const idx = geo.index;
      const source = idx.array;
      const snapshot = source.slice();
      const camera = new PerspectiveCamera(62, 393 / 852, 0.002, 12);
      camera.position.set(centre, 1.5 / 69, centre);
      const args = [{}, scene, camera, geo, mesh.material, null];
      const reset = () => {
        mesh.onAfterRender(...args);
        assert.equal(geo.index, idx);
        assert.equal(idx.array, source);
        assert.deepEqual(idx.array, snapshot);
        assert.deepEqual(geo.drawRange, { start: 0, count: Infinity });
      };
      for (const road of [undefined, { deck: () => 0 }]) {
        camera.userData.road = road;
        mesh.onBeforeRender(...args);
        assert.equal(geo.drawRange.count, Infinity);
        reset();
      }
      camera.userData.road = { deck: g.userData.deck };
      mesh.material.wireframe = true;
      mesh.onBeforeRender(...args);
      assert.equal(geo.drawRange.count, Infinity);
      reset();
      mesh.material.wireframe = false;
      for (const dx of [-1, 0, 1]) {
        camera.lookAt(centre + dx, -0.1, centre - 1);
        camera.updateMatrixWorld();
        mesh.onBeforeRender(...args);
        const end = geo.drawRange.count;
        assert.ok(end > 0 && end < source.length);
        const view = new Frustum().setFromProjectionMatrix(
          new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        );
        const p = geo.getAttribute("position");
        const v = new Vector3();
        let next = 0;
        for (let i = 0; i < source.length; i += 3) {
          if (next < end &&
              idx.array[next] === source[i] &&
              idx.array[next + 1] === source[i + 1] &&
              idx.array[next + 2] === source[i + 2]) {
            next += 3;
          } else {
            assert.ok(view.planes.some((plane) =>
              [0, 1, 2].every((j) =>
                plane.distanceToPoint(v.fromBufferAttribute(p, source[i + j])) < -0.00199,
              ),
            ));
          }
        }
        assert.equal(next, end);
        reset();
      }
    },
  });
});
