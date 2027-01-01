import { test } from "node:test";
import assert from "node:assert/strict";
import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three";
import { BRIDGE } from "../../drive/street-profile.ts";
import { reserveFootpath } from "../../drive/roads/walk-garden.ts";
import { clearance } from "../../drive/roads/clearance.ts";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { controlRoutes } from "../../scripts/roads/courses.mjs";

function sample(offset, { width = 6, bits = 0, under = 0 } = {}) {
  const g = new BufferGeometry(),
    n = 512;
  const at = (t) =>
    new Vector3(-400, 0, 359 + (Math.max(0, Math.min(1, t)) * n) / 69);
  const row = (v) =>
    new Float32BufferAttribute(new Float32Array((n + 1) * 2).fill(v), 1);
  g.userData = {
    deck: () => 0,
    look: 6 / n,
    tags: new Uint16Array(n + 1).fill(bits),
    under: new Uint8Array(n + 1).fill(under),
  };
  g.setAttribute("roadWidth", row(width));
  g.setAttribute("offsetM", row(offset));
  const posts = reserveFootpath(g, at, n, 250, new Set());
  const near = clearance([], true, () => false, undefined, undefined, posts);
  g.dispose();
  // Same centreline, local origin shift and lattice as serviceLines.
  return (m, r = 0.4, dx = 0) => {
    const p = at(m / n),
      ox = Math.round(p.x * 69 - 9.8);
    return near((p.x * 69 - ox - (width / 2 + 1.21) + dx + ox) / 69, p.z, r);
  };
}

test("歩行位置に重なる演出用の配電柱だけに空間を取る", () => {
  const near = sample(-4.52);
  assert.equal(near(256), true);
  assert.equal(near(256, 0.36), false);
  assert.equal(near(256, 0.87), false);
  assert.equal(near(256, 0.4, 0.001), false);
  assert.equal(near(256.001), false);
  assert.equal(near(255), false);
  assert.equal(near(256, 0.4, 8.42), false);
});

test("離れた歩道、反対側、橋、坑内、幅が対象外の道は変更しない", () => {
  for (const near of [
    sample(-5.02),
    sample(4.21),
    sample(-4.21, { bits: BRIDGE }),
    sample(-4.21, { under: 1 }),
    sample(-3.31, { width: 4.2 }),
    sample(-5.01, { width: 7.6 }),
  ])
    assert.equal(near(256), false);
});

test("名護をシークして戻っても実際の柱の格子上だけを避ける", async () => {
  const c = controlRoutes().find(({ id }) => id === "nago");
  await inspectCourse(
    { ...c, metres: 832 },
    async ({ g, at, length, update }) => {
      const { roadWidth } = g.attributes,
        count = roadWidth.count / 2 - 1;
      for (const m of [832, 928, 1152, 832]) {
        const t = m / length;
        await update(t);
        const p = at(t),
          f = at(t + 1 / length)
            .sub(at(t - 1 / length))
            .normalize();
        const off = roadWidth.getX(2 * Math.round(t * count)) / 2 + 1.21;
        const x = p.x - (f.z * off) / 69,
          z = p.z + (f.x * off) / 69;
        const { nearLane } = g.userData;
        assert.ok(nearLane(x, z, 0.4), String(m));
        assert.equal(nearLane(x + 0.001 / 69, z, 0.4), false);
      }
    },
  );
});
