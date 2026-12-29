import test from "node:test";
import assert from "node:assert/strict";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { shoreRoutes } from "../../scripts/roads/shore-routes.mjs";
import { waterFaces } from "../../scripts/roads/surface-water.mjs";
import { shoreReturn } from "../../scripts/roads/shore-return.mjs";
import { shoreEdge } from "../../scripts/roads/shore-edge.mjs";

async function coast(id, m, check) {
  const route = shoreRoutes().find((c) => c.id === id);
  await inspectCourse(
    { ...route, metres: m },
    async (ctx) => {
      await ctx.update(m / ctx.length);
      check(ctx, m);
    },
    { trackArms: true },
  );
}

test("本島北部の護岸直下で海面を平らにし、路肩の裏まで支える", () =>
  coast("shore-north-car", 1280, (ctx, m) => {
    const points = shoreEdge(ctx, m);
    assert.ok(points.length > 300 && points.some((p) => p.edge > 2.5));
    assert.deepEqual(
      points.filter((p) => p.gap > 0.11),
      [],
    );
    const { vertices, strip, centres } = waterFaces(ctx, m, null, 80);
    for (const g of [vertices, strip, centres]) {
      assert.ok(g.n > 100);
      assert.equal(g.high, 0, JSON.stringify(g));
    }
  }));

test("本島中部の起点で護岸の外へ続く道路の土を残す", () =>
  coast("shore-central-car", 80, (ctx, m) => {
    const points = shoreEdge(ctx, m);
    assert.ok(points.some((p) => p.m === 0));
    assert.deepEqual(
      points.filter((p) => p.gap > 0.7),
      [],
    );
    assert.deepEqual(
      shoreReturn(ctx, m, 80).filter((p) => p.miss),
      [],
    );
  }));
