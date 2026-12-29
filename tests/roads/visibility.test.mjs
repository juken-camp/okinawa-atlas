import { test } from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera, Mesh, MeshBasicMaterial } from "three";
import { tunnelRoutes } from "../../scripts/roads/tunnel-routes.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { installRays } from "../../scripts/roads/pixels.mjs";
import { streetGrid } from "../../drive/verge.ts";

async function atPass(samples) {
  const probe = { innerWidth: 393, innerHeight: 852 };
  installRays(probe);
  const c = tunnelRoutes().find((c) => c.id === "pass-omoto-car");
  return inspectCourse(
    { ...c, metres: 1273 },
    async ({ at, g, t, height, length, scene, update }) => {
      await update(t);
      const cam = new PerspectiveCamera(83, 393 / 852, 0.002, 12);
      // Same seated pose as capture.mjs, before and after changing draw order.
      cam.position.set(
        -5470.857774186143,
        1.3473542868137358,
        3215.4826333532087,
      );
      cam.rotation.set(-0.08631070041497604, 3.0075256622577045, 0, "YXZ");
      cam.userData.road = { at, length, t, deck: g.userData.deck };
      const { x, z } = cam.position;
      const a = 128 * Math.floor(x / 128),
        b = 128 * Math.floor(z / 128);
      const field = streetGrid(
        a,
        b,
        Math.round(x / 2) * 2,
        Math.round(z / 2) * 2,
        height,
        cam.userData.road,
      );
      const m = new Mesh(
        field,
        new MeshBasicMaterial({ transparent: true, depthWrite: false }),
      );
      m.userData.leg = at;
      m.position.set(a, 0, b);
      scene.add(m);
      cam.updateMatrixWorld(true);
      scene.updateMatrixWorld(true);
      const rays = probe.roadDistances(scene, cam, samples);
      scene.remove(m);
      field.dispose();
      m.material.dispose();
      return rays;
    },
  );
}
test("於茂登　手前の法面に約800 m奥の地表が重ならない", async () => {
  const sky = await atPass([
    [14, 411],
    [80, 409],
    [334, 367],
    [334, 379],
  ]);
  for (const q of sky) {
    const hits = q.hits.filter((h) => h.kind === "soil" && !h.back);
    assert.ok(hits.length >= 2);
    assert.ok(hits[0].d < 36 && hits.at(-1).d > 100);
    assert.ok(
      hits[0].i === Math.max(...hits.map((h) => h.i)),
      JSON.stringify(q),
    );
  }
});
test("於茂登　丘の先の下り坂が手前の上り車線を横切らない", async () => {
  const crest = await atPass([
    [225, 363],
    [232, 376],
  ]);
  for (const q of crest) {
    const hits = q.hits.filter((h) => h.kind === "branch");
    assert.ok(hits.length >= 2);
    assert.ok(hits[0].d < 48 && hits.at(-1).d > 63);
    assert.ok(
      hits[0].depth || hits[0].i === Math.max(...hits.map((h) => h.i)),
      JSON.stringify(q),
    );
  }
});

import * as ordering from "../../drive/roads/visibility.ts";
import { Vector3 } from "three";
test("同じ地形区画を往復しても重なる斜面を奥から描く。分割、表裏、頂点位置は変えない", () => {
  const at = (t) => new Vector3(63.157 + 1.68 * t, 0, 63.31 + 1.53 * t);
  const deck = () => 1;
  const p = streetGrid(0, 0, 64, 64, (u, v) => Math.sin(u * v) * 0.02 + 1, {
    at,
    length: 157,
    t: 0,
    deck,
  });
  const v = p.attributes.position,
    pos = v.array.slice();
  const n = p.parameters.widthSegments,
    h = p.parameters.heightSegments;
  const index = p.index;
  function inspect(t) {
    const eye = at(t),
      seen = new Int32Array(n * h).fill(-1);
    for (let i = 0; i < index.count; i += 6) {
      const a = index.getX(i),
        k = a - Math.floor(a / (n + 1));
      assert.equal(seen[k], -1);
      seen[k] = i;
      assert.ok(
        index.getX(i + 1) === a + n + 1 &&
          index.getX(i + 2) === a + 1 &&
          index.getX(i + 3) === a + n + 1 &&
          index.getX(i + 4) === a + n + 2 &&
          index.getX(i + 5) === a + 1,
      );
    }
    assert.ok(seen.every((x) => x !== -1));
    for (let z = 0; z < h; z++)
      for (let x = 0; x < n; x++) {
        const i = x + z * n;
        if (x + 1 < n)
          assert.equal(seen[i] < seen[i + 1], v.getX(x + 1) <= eye.x);
        if (z + 1 < h)
          assert.equal(
            seen[i] < seen[i + n],
            v.getZ((z + 1) * (n + 1)) <= eye.z,
          );
      }
    assert.deepEqual(v.array, pos);
  }
  inspect(0);
  const rev = index.version;
  ordering.focusTerrain(deck, at(0.001));
  assert.equal(index.version, rev);
  ordering.focusTerrain(deck, at(1));
  inspect(1);
  assert.ok(index.version > rev);
  assert.ok(
    index.updateRanges.length &&
      index.updateRanges[0].count < index.count * 0.55,
  );
  ordering.focusTerrain(deck, at(0));
  inspect(0);
  p.dispose();
  const after = index.version;
  ordering.focusTerrain(deck, at(1));
  assert.equal(index.version, after);
});
