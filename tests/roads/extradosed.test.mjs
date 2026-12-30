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
