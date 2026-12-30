import assert from "node:assert/strict";
import { test } from "node:test";
import {
  Mesh,
  MeshBasicMaterial,
  DoubleSide,
  BufferGeometry,
  Float32BufferAttribute,
} from "three";
import {
  channelEdge,
  channelEdgeReport,
} from "../../scripts/roads/channel-edge.mjs";
import { channelRoutes } from "../../scripts/roads/channel-routes.mjs";

function check(r) {
  assert.ok(r.n > 0, JSON.stringify(r));
  for (const key of ["lip", "low", "high"])
    assert.equal(r[key], r.n, JSON.stringify(r));
  assert.ok(r.open > r.n * 0.8, JSON.stringify(r));
  assert.equal(r.over, 0);
  assert.equal(r.intrusion, 0);
  assert.equal(r.unsupported, 0);
}
function slab(reverse) {
  const batch = new BufferGeometry(),
    vertices = [],
    carriage = [],
    rows = [];
  for (let j = 0; j <= 24; j++) {
    const half = 3.2 + (0.5 * j) / 24,
      sign = j % 5 === 2 ? -1 : 1,
      k = vertices.length / 3;
    rows.push(sign < 0 ? ~k : k);
    for (const d of [-half * sign, half * sign]) {
      vertices.push(
        11 + (d + j * 0.51) / 69,
        (5 + j * 0.09 + d * 0.03) / 69,
        27 + (6.3 * j - d * 0.078) / 69,
      );
      carriage.push(d, 0, half, 0);
    }
  }
  batch.setAttribute("position", new Float32BufferAttribute(vertices, 3));
  batch.setAttribute("carriage", new Float32BufferAttribute(carriage, 4));
  batch.userData.channelRows = [reverse ? rows.reverse().map((r) => ~r) : rows];
  return batch;
}
test("横断勾配と記録の反転があっても桁の両側が開いたまま上下の桟が続く", async () => {
  const { Details } = await import("../../drive/roads/details.ts");
  const { channelSoffits } = await import("../../drive/roads/viaduct.ts");
  let forward;
  for (const reverse of [false, true]) {
    const batch = slab(reverse);
    const deck = new Details(11, 27);
    assert.equal(channelSoffits(deck, batch), 1);
    const mesh = new Mesh(
      deck.bake(),
      new MeshBasicMaterial({ side: DoubleSide }),
    );
    mesh.position.set(deck.ox, 0, deck.oz);
    mesh.scale.setScalar(1 / 69);
    check(channelEdge(batch, mesh));
    assert.ok(deck.position.every(Number.isFinite));
    assert.ok(deck.faces.every((i) => i >= 0 && i < deck.position.length / 3));
    // Reversing both the order and the sign of the road samples must
    // not change the spacing of the uprights or leave an open end.
    const points = [];
    for (let i = 0; i < deck.position.length; i += 3)
      points.push(
        deck.position
          .slice(i, i + 3)
          .map((x) => Math.round(x * 1000))
          .join(","),
      );
    points.sort();
    if (reverse) assert.deepEqual(points, forward);
    else forward = points;
    mesh.material.dispose();
    mesh.geometry.dispose();
    batch.dispose();
  }
});
test("岸から見る周辺橋の光が通る部分を独立に検査する", async () => {
  const c = channelRoutes().find((q) => q.id === "channel-geruma-walk");
  // Exercise the same channel fallback if the surveyed span cannot load.
  const report = await channelEdgeReport(c, ["roads/b2/"]);
  assert.equal(report.spans, 1);
  check(report);
});
