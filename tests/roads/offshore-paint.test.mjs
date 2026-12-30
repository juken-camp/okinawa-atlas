import assert from "node:assert/strict";
import { test } from "node:test";
import { MeshStandardMaterial } from "three";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { bridgeRoutes } from "../../scripts/roads/bridge-routes.mjs";
import { streetGrid } from "../../drive/verge.ts";
import { channelColour } from "../../drive/roads/shore-paint.ts";
import { shoreDistance } from "../../drive/roads/foreshore.ts";

for (const name of ["hamahiga", "kouri", "ikema", "kurima", "irabu"])
  test(name + " 遠い橋の下の海だけを海色にする", async () => {
    const c = bridgeRoutes().find(
      (c) => c.id === "bridge-" + name + "-walk-rev",
    );
    await inspectCourse(c, async ({ g, t, length, at, height }) => {
      const p = at(t),
        deck = g.userData.deck;
      const left = Math.floor(p.x / 128) * 128,
        top = Math.floor(p.z / 128) * 128;
      const grid = streetGrid(
        left,
        top,
        2 * Math.round(p.x / 2),
        2 * Math.round(p.z / 2),
        height,
        { at, t, length, deck },
      );
      const a = grid.attributes.position;
      const sea = shoreDistance(deck);
      const mask = grid.attributes.channelWater;
      let count = 0,
        other = 0;
      for (let i = 0; i < a.count; i++) {
        const x = left + a.getX(i),
          z = top + a.getZ(i);
        const d = Math.hypot(x - p.x, z - p.z) * 69;
        if (d > 108) continue;
        if (d < 16) {
          assert.ok(deck(t) * 69 > 6);
          assert.ok(Math.abs(a.getY(i) * 69) < 0.08);
          assert.ok(!Number.isFinite(sea?.(x, z)));
          assert.equal(mask?.getX(i) ?? 0, 1);
          count++;
        }
        if (d > 95 && !mask?.getX(i)) other++;
      }
      assert.ok(count > 38 && other > 140);
      grid.dispose();
    });
  });

test("海面の細かい波に4m角の地面テクスチャの縁を使わない", () => {
  const g = { hasAttribute: (name) => name === "channelWater" };
  const mat = new MeshStandardMaterial();
  const input =
    "water=mix(water,seaSide,tideCoverage);\nfloat ripples=(earth.r-.77)*(1.-smoothstep(.09,.54,length(fwidth(xy))));";
  const shader = {
    vertexShader: "#include <begin_vertex>",
    fragmentShader: input,
  };
  const off = channelColour(g, mat);
  mat.onBeforeCompile(shader);
  assert.doesNotMatch(shader.fragmentShader, /float ripples=\(earth\.r/);
  assert.match(shader.fragmentShader, /fwidth\(xy\)/);
  assert.match(shader.fragmentShader, /float ripples=/);
  off();
  mat.dispose();
});

test("沿岸と橋の読込順に依存せず、陸・岸・橋台を保護して解除できる", async () => {
  const { BufferGeometry, Float32BufferAttribute, PlaneGeometry } =
    await import("three");
  const { bridgeCells, shoreCells } = await import(
    "../../drive/roads/offshore.ts"
  );
  const { shorePaint } = await import("../../drive/roads/shore-paint.ts");
  const { shoreEdges } = await import("../../drive/roads/foreshore.ts");
  for (const bridgeFirst of [true, false]) {
    const road = new BufferGeometry(),
      deck = () => 5 / 69;
    road.userData.deck = deck;
    const samples = [
      [0, 2],
      [0, -2],
      [0, 0.06],
      [2, 2],
      [-2, 2],
    ];
    road.setAttribute(
      "position",
      new Float32BufferAttribute(
        samples.flatMap(([x, z]) => [x - 0.05, 5 / 69, z, x + 0.05, 5 / 69, z]),
        3,
      ),
    );
    const coast = shoreEdges(new Map([["bay", { coast: [-4, 0, 8, 0] }]]));
    const span = { bearings: [10, 190] };
    const marks = new Map([
      [0, { span, m: 25 }],
      [1, { span, m: 60 }],
      [2, { span, m: 90 }],
      [3, { span, m: 198 }],
    ]);
    const tile = new PlaneGeometry();
    tile.setAttribute(
      "position",
      new Float32BufferAttribute(
        [0, 0, 2, 0.01, 0.2 / 69, 2, 0, 0, -2, 0, 0, 0.06, 2, 0, 2, -2, 0, 2],
        3,
      ),
    );
    const mat = new MeshStandardMaterial();
    const original = mat.onBeforeCompile;
    const key = mat.customProgramCacheKey;
    shorePaint(tile, deck, 0, 0, 0, 0);
    const off = channelColour(tile, mat);
    const data = [
      () => shoreCells(deck, coast),
      () => bridgeCells(road, marks),
    ];
    if (bridgeFirst) data.reverse();
    data[0]();
    assert.equal(mat.onBeforeCompile, original);
    assert.equal(tile.attributes.channelWater, undefined);
    data[1]();
    assert.notEqual(mat.onBeforeCompile, original);
    assert.deepEqual(
      [...tile.attributes.channelWater.array],
      [255, 0, 0, 0, 0, 0],
    );
    off();
    assert.equal(mat.onBeforeCompile, original);
    assert.equal(mat.customProgramCacheKey, key);
    marks.set(4, { span, m: 121 });
    bridgeCells(road, marks);
    assert.deepEqual(
      [...tile.attributes.channelWater.array],
      [255, 0, 0, 0, 0, 0],
    );
    tile.dispose();
    road.dispose();
    mat.dispose();
  }
});
