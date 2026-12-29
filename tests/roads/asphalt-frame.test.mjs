import { test } from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { roadGeometry } from "../../drive/roads/ribbon.ts";
import { runModel, segment } from "../../scripts/roads/model.mjs";
import { SIDEWALK } from "../../drive/street-profile.ts";

test("遠い島と奇数個の区間でも進行方向で舗装の基準を動かさない", () => {
  for (const sign of [-1, 1]) {
    for (const length of [18, 19, 8192]) {
      const path = (t) =>
        new Vector3(-4702.49 + ((t - 0.5) * sign * length) / 69, 0, 3517.51);
      const g = roadGeometry(path, length, false, () => 0);
      assert.deepEqual(g.userData.asphaltOrigin.toArray(), [-4700, 3520]);
      g.dispose();
    }
  }
});

test("歩道の天端と枝道の再構築に本線と同じ原点を使う", async () => {
  await runModel({
    walking: true,
    withRibbon: true,
    rows: [
      segment(6, -45, 0, 0, 0, 64 | SIDEWALK),
      segment(6, 0, 0, 45, 0, 64 | SIDEWALK),
    ],
    inspect: async ({ g, scene, update }) => {
      const origin = g.userData.asphaltOrigin;
      assert.ok(origin?.isVector2);
      for (const p of [0.2, 0.8, 0.5]) {
        await update(p);
        const side = scene.children.find(
          (o) => o.geometry?.attributes.carriage,
        );
        const pavement = scene.getObjectByName("road-pavement");
        assert.equal(side.geometry.userData.asphaltOrigin, origin);
        assert.equal(pavement.geometry.userData.asphaltOrigin, origin);
      }
    },
  });
});
