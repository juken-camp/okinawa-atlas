import assert from "node:assert/strict";
import { test } from "node:test";
import { centre, runModel, segment } from "../../scripts/roads/model.mjs";
import { barrierRoutes } from "../../scripts/roads/barrier-routes.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { trace } from "../../scripts/roads/surface-check.mjs";
import { surfaceAt } from "../../scripts/roads/contact.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";

test("辺戸の傾斜地で、車と徒歩の両端まで路床が切れない", async () => {
  let gaps = 0;
  for (const c of barrierRoutes().filter((c) => c.id.includes("narrow"))) {
    const r = await inspectCourse(c, trace);
    assert.equal(r.covered, 0);
    assert.equal(r.empty, 0, c.id + " " + r.maxEmpty);
    gaps += r.deep;
  }
  assert.ok(gaps > 200, "地形を持ち上げて空隙を隠していない");
});

async function slope({
  kind = 5,
  bits = 0,
  elevation = 11,
  pitch = 0.34,
  layer = 0,
} = {}) {
  return runModel({
    rows: [segment(kind, -45, 0, 45, 0, bits)],
    height: (_, z) => Math.max(0, elevation / 69 + (z - centre) * pitch),
    details: layer ? [[[0, 0, 0, 0, 0, 0, 0, layer]], [], [], []] : undefined,
    withRibbon: true,
    inspect: ({ scene, g }) => {
      const mesh = scene.getObjectByName("road-details");
      const top = mesh.visible
        ? surfaceAt(
            mesh.geometry,
            centre,
            centre,
            mesh.position.x,
            mesh.position.z,
            140,
            69 * mesh.scale.x,
          )
        : () => undefined;
      return {
        n: g.userData.slabPieces,
        centre: top(0, 0),
        verge: top(0, -2.75),
        edge: top(0, -3.65),
        deck: g.userData.deck(0.5) * 69,
      };
    },
  });
}
test("横断斜面の盛土は舗装の下から地形へ戻し、平地と海面に足さない", async () => {
  const r = await slope();
  assert.ok(r.n >= 59);
  for (const h of [r.centre, r.verge])
    assert.ok(Math.abs(h - r.deck + 0.084) < 0.001);
  assert.ok(r.edge < r.verge - 0.3);
  for (const opt of [
    { pitch: 0 },
    { elevation: 0 },
    { elevation: 0.6 },
    { kind: 15 },
    { layer: 1 },
    { layer: -1 },
  ]) {
    const q = await slope(opt);
    assert.equal(q.n, 0, JSON.stringify(opt));
  }
  const bridge = await slope({ bits: BRIDGE });
  assert.ok(bridge.n > 0);
  assert.equal(bridge.edge, undefined);
});
