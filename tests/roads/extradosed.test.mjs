import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { approachRoutes } from "../../scripts/roads/approach-routes.mjs";
import {
  baseContact,
  localSurfaces,
} from "../../scripts/roads/branch-contact.mjs";

const a = approachRoutes().find((c) => c.id === "approach-takuji");
const reverse = { ...a, mode: "walk", from: a.to, to: a.from };
function wires(scene) {
  const o = scene.getObjectByName("bridge-pickets");
  const { uv, position: p } = o.geometry.attributes;
  const end = (j) => [
    o.position.x * 69 + p.getX(j),
    p.getY(j),
    o.position.z * 69 + p.getZ(j),
  ];
  const lines = [];
  for (let j = 0; j < (uv?.count ?? 0); j++) {
    if (uv.getY(j) >= 0) continue;
    lines.push([end(j), end(j + 2)]);
    j += 3;
  }
  return lines;
}
const distance = (p, q) => Math.hypot(...p.map((v, i) => v - q[i]));
function check(lines) {
  assert.equal(lines.length, 60);
  for (let k = 0; k < lines.length; k += 15) {
    for (let i = k + 1; i < k + 15; i++) {
      const [[x, , z], [, h]] = lines[i - 1];
      const [[u, , v], [, y]] = lines[i];
      assert.ok(Math.abs(Math.hypot(x - u, z - v) - 4) < 0.01);
      assert.ok(Math.abs(y - h - 0.8) < 0.001);
    }
  }
}
test("またきな大橋の両主塔と斜材は順逆と表示窓で位置を保ち、取付も残る", async () => {
  let previous;
  for (const c of [a, reverse]) {
    await inspectCourse(
      c,
      async (ctx) => {
        const { length, g, scene, update } = ctx;
        for (const m of [2.6, 94, 212, 490, 610, 94]) {
          const t = c === a ? m / length : 1 - m / length;
          await update(t);
          assert.equal(g.userData.bridgeCount, 0);
          const current = wires(scene);
          check(current);
          const limit = m === 2.6 ? 0.015 : 0.002;
          if (previous) {
            current.flat().forEach((v, j) => {
              const delta = distance(v, previous[j]);
              assert.ok(delta < limit, JSON.stringify({ m, j, delta }));
            });
          }
          previous = current.flat();
          if (m !== 2.6) continue;
          const { p, branches } = localSurfaces(ctx, t * length, 128);
          // Independent lane endpoint and axis, in atlas metres.
          const x0 = (10700 / 128) * 69,
            z0 = (-34997 / 128) * 69;
          const d = Math.hypot(325, 214),
            dx = -325 / d,
            dz = -214 / d;
          const along = ([x, , z]) => (x - x0) * dx + (z - z0) * dz;
          let returns = 0;
          for (const [foot, head] of current) {
            assert.ok(Math.abs(Math.abs(along(head) - 82) - 1.44) < 0.01);
            const m = along(foot);
            if (m > 0) continue;
            // The inner end of the bracket is tucked under the actual dry
            // approach. Check the rendered branch triangles in both directions.
            const sign = Math.sign((foot[0] - x0) * dz - (foot[2] - z0) * dx);
            const x = x0 - p.x * 69 + m * dx + sign * 2.54 * dz;
            const z = z0 - p.z * 69 + m * dz - sign * 2.54 * dx;
            const gap = branches(x, z) - (foot[1] - 0.6);
            assert.ok(gap > 0.06 && gap < 0.5, JSON.stringify({ m, gap }));
            returns++;
          }
          assert.equal(returns, 4);
          const rows = baseContact(ctx, t * length, 128);
          assert.ok(rows.length >= 32);
          assert.ok(rows.every((r) => r.gap >= -0.02 && r.gap <= 0.27));
        }
      },
      { trackArms: true },
    );
  }
});

test("またきな大橋の補助データを欠いた場合に別の橋に見立てない", async () => {
  await inspectCourse(
    a,
    async (ctx) => {
      await ctx.update(80 / ctx.length);
      assert.equal(wires(ctx.scene).length, 0);
    },
    { offline: ["roads/v2/3504-1733.bin"] },
  );
});

test("またきな大橋の可変断面と橋脚は路面に納まり、投影を桁幅に限る", async () => {
  for (const c of [a, reverse]) {
    await inspectCourse(c, async (ctx) => {
      const m = c === a ? 82 : ctx.length - 82;
      await ctx.update(m / ctx.length);
      const { p, route } = localSurfaces(ctx, m, 148);
      const slab = ctx.scene.getObjectByName("road-details");
      const pier = ctx.scene.getObjectByName("road-steel");
      const geo = slab.geometry,
        { position: v, uv } = geo.attributes;
      const origin = (mesh) => [
        (mesh.position.x - 10700 / 128) * 69,
        (mesh.position.z + 34997 / 128) * 69,
      ];
      const [x0, z0] = origin(slab);
      const L = Math.hypot(325, 214),
        dx = -325 / L,
        dz = -214 / L;
      const station = (x, z) => dx * x + dz * z;
      const width = (x, z) => dz * x - dx * z;
      const sections = [];
      const upper = new Set();
      for (let k = 0; k < v.count; k++) {
        if (!(uv.getY(k) < 0 && uv.getY(k) > -0.5)) continue;
        const x = x0 + (v.getX(k + 3) + v.getX(k + 4)) * 0.5;
        const z = z0 + (v.getZ(k + 3) + v.getZ(k + 4)) * 0.5;
        const s = station(x, z);
        assert.ok(Math.abs(width(x, z)) < 0.6);
        assert.ok(Math.abs(uv.getX(k) - s - 8) < 0.002);
        const span = (offset) =>
          width(
            v.getX(k + 7 - offset) - v.getX(k + offset),
            v.getZ(k + 7 - offset) - v.getZ(k + offset),
          );
        assert.ok(Math.abs(span(3) - 11.3) < 0.001);
        const cap = v.getY(k + 3);
        const depth = cap + 0.37 - v.getY(k);
        const bottom = span(0);
        assert.ok(depth >= 3.499 && depth <= 6.001);
        if (Math.abs(s - 82) < 2.75) {
          assert.ok(Math.abs(depth - 6) < 0.001);
          assert.ok(Math.abs(bottom - 5.148) < 0.001);
        }
        if (Math.abs(s - 82) > 35) {
          assert.ok(Math.abs(depth - 3.5) < 0.001);
          assert.ok(Math.abs(bottom - 7) < 0.001);
        }
        if (s > 0.05) {
          const road = route(
            x + (10700 / 128 - p.x) * 69,
            z + (-34997 / 128 - p.z) * 69,
          );
          // The old bed spans 84 to 570 mm under the road.
          assert.ok(
            road - cap > 0.084 && road - cap < 0.57,
            JSON.stringify({ s, road, cap }),
          );
        }
        upper.add(k + 3);
        upper.add(k + 4);
        sections.push(s);
        k += 7;
      }
      assert.equal(sections.length, 65);
      sections.forEach((s, i) => assert.ok(Math.abs(s - 3 * i) < 0.002));
      assert.equal(slab.castShadow, true);
      const before = { ...geo.drawRange };
      slab.onBeforeShadow(null, slab, null, null, geo, null, null);
      const { start, count } = geo.drawRange;
      assert.equal(count, 128 * 3);
      for (let i = start; i < start + count; i++)
        assert.ok(upper.has(geo.index.getX(i)));
      slab.onAfterShadow(null, slab, null, null, geo, null, null);
      assert.deepEqual(geo.drawRange, before);
      const [ax, az] = origin(pier);
      const spine = pier.geometry.attributes.position;
      const floor = [],
        offset = [];
      for (let k = 0; k < spine.count; k++) {
        const x = ax + spine.getX(k),
          z = az + spine.getZ(k);
        if (
          Math.abs(Math.abs(station(x, z) - 82) - 2.75) > 0.001 ||
          spine.getY(k) >= 65
        )
          continue;
        offset.push(width(x, z));
        floor.push(spine.getY(k));
      }
      assert.equal(floor.length, 4);
      const lo = Math.min(...offset),
        hi = Math.max(...offset),
        r = (lo + hi) * 0.5;
      assert.ok(Math.abs(hi - lo - 10.7) < 0.001 && Math.abs(r) < 0.6);
      const y = route(
        (10700 / 128 - p.x) * 69 + dx * 82 + dz * r,
        (-34997 / 128 - p.z) * 69 + dz * 82 - dx * r,
      );
      assert.ok(Math.abs(y - floor[0] - 33.018) < 0.003);
      assert.ok(Math.max(...floor) - Math.min(...floor) < 0.001);
    });
  }
});
