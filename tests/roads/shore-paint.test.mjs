import { test } from "node:test";
import assert from "node:assert/strict";
import { MeshStandardMaterial, PlaneGeometry } from "three";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { shoreRoutes } from "../../scripts/roads/shore-routes.mjs";
import { streetGrid } from "../../drive/verge.ts";
import { shoreDistance } from "../../drive/roads/foreshore.ts";
import { channelColour } from "../../drive/roads/shore-paint.ts";

test("橋下の海面から地図の車道を除き、道路タイルの処理を復元する", async () => {
  const c = shoreRoutes().find((q) => q.id === "shore-tokashiki-car");
  await inspectCourse({ ...c, metres: 5 }, async (ctx) => {
    const { g, at, t, length, height } = ctx;
    await ctx.update(t);
    const deck = g.userData.deck;
    const sea = shoreDistance(deck);
    const p = at(t),
      left = Math.floor(p.x / 128) * 128,
      top = Math.floor(p.z / 128) * 128;
    const grid = streetGrid(
      left,
      top,
      2 * Math.round(p.x / 2),
      2 * Math.round(p.z / 2),
      height,
      { at, length, t, deck },
    );
    const a = grid.attributes.position,
      mask = grid.attributes.channelWater;
    assert.ok(mask && mask.count === a.count);
    let water = 0,
      land = 0;
    for (let i = 0; i < a.count; i++) {
      const x = left + a.getX(i),
        z = top + a.getZ(i);
      if (Math.hypot(x - p.x, z - p.z) > 2) continue;
      const d = sea(x, z);
      if (d >= 24 && a.getY(i) * 69 < 0.08) {
        assert.equal(mask.getX(i), 1);
        water++;
      } else if (d <= 0) {
        assert.equal(mask.getX(i), 0);
        land++;
      }
    }
    assert.ok(water > 30 && land > 30, JSON.stringify({ water, land }));
    const mat = new MeshStandardMaterial();
    const bare = new PlaneGeometry();
    assert.equal(channelColour(bare, mat), undefined);
    const key = mat.customProgramCacheKey;
    const before = (mat.onBeforeCompile = function (shader) {
      shader.fragmentShader += "water=mix(water,seaSide,tideCoverage);";
    });
    const off = channelColour(grid, mat);
    const shader = {
      vertexShader: "#include <begin_vertex>",
      fragmentShader: "",
    };
    mat.onBeforeCompile(shader);
    assert.match(shader.vertexShader, /channelWater/);
    assert.match(shader.fragmentShader, /tideCoverage/);
    assert.match(shader.fragmentShader, /roadTide/);
    assert.notEqual(mat.customProgramCacheKey, key);
    off();
    assert.equal(mat.onBeforeCompile, before);
    assert.equal(mat.customProgramCacheKey, key);
    bare.dispose();
    mat.dispose();
    grid.dispose();
  });
});
