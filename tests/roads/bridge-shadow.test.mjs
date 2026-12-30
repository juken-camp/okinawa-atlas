import test from "node:test";
import assert from "node:assert/strict";
import { Raycaster, Vector3 } from "three";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import {
  bridgeRoutes,
  causewayRoutes,
} from "../../scripts/roads/bridge-routes.mjs";
import { channelRoutes } from "../../scripts/roads/channel-routes.mjs";
import { shoreRoutes } from "../../scripts/roads/shore-routes.mjs";

// Derive the upper slab from the measured sections, independently
// of the index range that Three.js submits to a shadow camera.
function verify(ctx, n, run) {
  const mesh = ctx.scene.getObjectByName("road-details");
  const geo = mesh.geometry;
  const { position: p, uv } = geo.attributes;
  const upper = new Set();
  const bearing = [];
  for (let i = 0; i < p.count; i++) {
    if (!(uv.getY(i) < 0 && uv.getY(i) > -0.5)) continue;
    const left = i + n / 2 - 1,
      right = left + 1;
    assert.equal(uv.getX(i), uv.getX(i + n - 1));
    assert.equal(p.getY(left), p.getY(right));
    upper.add(left);
    upper.add(right);
    bearing.push(uv.getX(i));
    i += n - 1;
  }
  assert.ok(upper.size > 12);
  assert.equal(mesh.castShadow, true);
  const idx = geo.index.array,
    expected = [];
  for (let i = 0; i < idx.length; i += 3)
    if (upper.has(idx[i]) && upper.has(idx[i + 1]) && upper.has(idx[i + 2]))
      expected.push(idx[i], idx[i + 1], idx[i + 2]);
  const view = { ...geo.drawRange };
  mesh.updateMatrixWorld(true);
  for (let pass = 0; pass < 2; pass++) {
    mesh.onBeforeShadow(null, mesh, null, null, geo, null, null);
    const { start, count } = geo.drawRange;
    assert.ok(count > 0 && count < idx.length);
    assert.deepEqual(Array.from(idx.subarray(start, start + count)), expected);
    run?.(mesh, bearing);
    mesh.onAfterShadow(null, mesh, null, null, geo, null, null);
    assert.deepEqual(geo.drawRange, view);
  }
}

for (const key of ["bridge-kouri-walk-rev", "bridge-hamahiga-car"])
  test(
    key + " では桁上面だけが海に影を落とし、広い経路帯が残らない",
    async () => {
      const c = bridgeRoutes().find((q) => q.id === key);
      await inspectCourse(c, (ctx) =>
        verify(ctx, 8, (mesh) => {
          const { at, g, t, length } = ctx;
          const ray = new Raycaster();
          for (const offset of [-120, -60, 0, 60, 120]) {
            const m = t + offset / length;
            const a = at(m - 1 / length),
              b = at(m + 1 / length);
            const axis = new Vector3(b.z - a.z, 0, a.x - b.x).normalize();
            const from = at(m);
            from.y = g.userData.deck(m);
            for (const side of [-8, 0, 8]) {
              ray.set(
                from.clone().addScaledVector(axis, side / 69),
                new Vector3(0, -1, 0),
              );
              const hit = ray.intersectObject(mesh, false)[0];
              if (side) assert.equal(hit, undefined);
              else
                assert.ok(
                  hit && 69 * hit.distance > 0.32 && 69 * hit.distance < 0.64,
                );
            }
          }
        }),
      );
    },
  );

test("対岸の慶留間橋は支承間だけを投影し、海中道路は一枚の共通桁を使う", async () => {
  const c = channelRoutes().find((q) => q.id === "channel-geruma-walk");
  await inspectCourse(c, (ctx) =>
    verify(ctx, 8, (_mesh, chain) => {
      assert.ok(Math.min(...chain) >= 6);
      assert.ok(Math.max(...chain) <= 246);
    }),
  );
  await inspectCourse(causewayRoutes()[0], (ctx) => verify(ctx, 10));
});

test("箱桁のない路肩や歩道は一括して影に加えない", async () => {
  const c = shoreRoutes().find((q) => q.id === "shore-kume-e-car");
  await inspectCourse({ ...c, metres: 355 }, (ctx) => {
    const mesh = ctx.scene.getObjectByName("road-details");
    assert.ok(mesh.visible);
    assert.equal(mesh.castShadow, false);
  });
});

test("海中道路で桁を離れたら解除し、戻れば現在の橋だけを再投影する", async () => {
  await inspectCourse(causewayRoutes()[0], async (ctx) => {
    const mesh = ctx.scene.getObjectByName("road-details");
    for (const [m, casts] of [
      [511, true],
      [1615, false],
      [2810, true],
      [1790, false],
      [511, true],
    ]) {
      await ctx.update(m / ctx.length);
      assert.ok(mesh.visible);
      assert.equal(mesh.castShadow, casts);
      const geo = mesh.geometry;
      const prior = { ...geo.drawRange };
      geo.setDrawRange(3, 6);
      mesh.onBeforeShadow(null, mesh, null, null, geo, null, null);
      if (casts) {
        const { start, count } = geo.drawRange;
        assert.ok(count > 6 && count < geo.index.count);
        assert.equal(start + count, geo.index.count);
      } else {
        assert.deepEqual(geo.drawRange, { start: 3, count: 6 });
      }
      mesh.onAfterShadow(null, mesh, null, null, geo, null, null);
      assert.deepEqual(geo.drawRange, { start: 3, count: 6 });
      geo.setDrawRange(prior.start, prior.count);
    }
  });
});
