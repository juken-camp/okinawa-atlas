import { test } from "node:test";
import assert from "node:assert/strict";
import { channelRoutes } from "../../scripts/roads/channel-routes.mjs";
import { shellReport } from "../../scripts/roads/bridge-shell.mjs";

for (const c of channelRoutes()) {
  test(c.id + " 岸から見える連続した橋の桁を途中で切らない", async () => {
    // The surveyed Geruma span must still fall back to its original chain.
    const offline = c.id === "channel-geruma-walk" ? ["roads/b2/"] : [];
    const result = await shellReport(c, c.metres, true, offline);
    // The bed survey uses twice as many sections. Exposed water should
    // account for most of the span, even after excluding both landings.
    assert.ok(result.n >= 0.4 * result.bed.all.n, JSON.stringify(result));
    assert.equal(result.open, 0, JSON.stringify(result));
    assert.ok(result.floor > 0.03, JSON.stringify(result));
    assert.equal(result.poke, 0, JSON.stringify(result));
    for (const group of [result.bed.joints, result.bed.far]) {
      assert.ok(group.n >= 20, JSON.stringify(result));
      assert.equal(group.high, 0, JSON.stringify(result));
    }
  });
}

import { Vector3 } from "three";
import { roadGeometry } from "../../drive/roads/ribbon.ts";
import {
  registerShore,
  protectShore,
  shoreTrim,
} from "../../drive/roads/foreshore.ts";
import { network } from "../../drive/roads/network.ts";
import { BRIDGE, ONE_WAY } from "../../drive/street-profile.ts";

test("逆向きに記録された桁で地形を開け、欠測と経路変更では元に戻す", async () => {
  const { buildBranches } = await import("../../drive/roads/branches.ts");
  const { channelSoffits } = await import("../../drive/roads/viaduct.ts");
  const { Details } = await import("../../drive/roads/details.ts");
  const height = (x, z) => 0.14 + 0.08 * (x - 1.5) + 0.03 * (z - 1.5);
  const g = roadGeometry(
    (t) => new Vector3(0.5 + 2 * t, 0, 1),
    138,
    false,
    height,
  );
  const coast = [];
  for (let i = -2; i < 5; i++) coast.push(i, 1.3, 1, 0, i + 1, 1.9, -1, 0);
  registerShore(g, 138, new Map([["crossing", { coast }]]));
  const trim = shoreTrim(g.userData.deck, [1.57], [1.55], 0, 0);
  const a = [7, 1.5, 1.1, 1.57, 1.55, BRIDGE | ONE_WAY, { layer: 1 }];
  const b = [
    7,
    1.48,
    2.1,
    1.57,
    1.55,
    BRIDGE | ONE_WAY,
    { layer: 1, reverse: 1 },
  ];
  const roads = [
    [7, 1.46, 0.72, 1.5, 1.1, 0],
    a,
    b,
    [7, 1.48, 2.1, 1.45, 2.45, 0],
  ];
  function build({ links = [a, b], rows = roads, walk = false } = {}) {
    const graph = network(rows);
    protectShore(g.userData.deck, graph, []);
    const samples = walk
      ? [{ x: 1.55, z: 1.39, width: 1.8, vergeL: 0.16, vergeR: 0.16 }]
      : [];
    const branch = buildBranches(links, graph, samples, g, height);
    const steel = new Details(1, 1);
    const spans = channelSoffits(steel, branch);
    const points = branch.userData.channelRows?.[0]?.length;
    let soil = height(1.57, 1.55);
    trim({ getY: () => soil, setY: (_, h) => (soil = h) }, []);
    branch.dispose();
    return { spans, points, soil, mesh: steel.position };
  }
  const first = build();
  assert.equal(first.spans, 1);
  assert.equal(first.soil, 0);
  assert.equal(
    first.points,
    1 +
      [a, b].reduce(
        (sum, e) =>
          sum + Math.ceil((Math.hypot(e[3] - e[1], e[4] - e[2]) * 69) / 7.2),
        0,
      ),
  );
  for (const option of [
    { walk: true },
    { links: [a] },
    { rows: [...roads, [3, 1.2, 1.55, 2, 1.55, 0]] },
    { rows: [...roads, [7, 1.57, 1.55, 1.9, 1.55, 0]] },
  ]) {
    const blank = build(option);
    assert.equal(blank.spans, 0, JSON.stringify(option));
    assert.ok(blank.soil > 0.1);
  }
  b[6].reverse = 0;
  assert.equal(build().spans, 0);
  b[6].reverse = 1;
  b[6].layer = 2;
  assert.equal(build().spans, 0);
  b[6].layer = 1;
  assert.deepEqual(build(), first);
  assert.deepEqual(build({ links: [b, a] }), first);
  g.dispose();
});
