import test from "node:test";
import assert from "node:assert/strict";
import { accessRoutes } from "../../scripts/roads/shore-routes.mjs";
import { outerContact } from "../../scripts/roads/verge-contact.mjs";

test("海中道路・歩道と並行車路の間を支え、往復とも車道の上を覆わない", async (t) => {
  for (const shared of [false, true]) {
    const out = [];
    for (const c of accessRoutes()) {
      const r = await outerContact(c, 0.5, shared);
      out.push(r);
      t.diagnostic(
        JSON.stringify({ shared, ...r, worst: r.worst.slice(0, 1) }),
      );
      assert.ok(r.small > 2150);
      assert.ok(r.n > 3400);
      assert.ok(r.cover > 2000);
      assert.equal(r.buried, 0);
      assert.equal(r.low, 0);
    }
    assert.equal(out[0].n, out[1].n);
    assert.ok(Math.abs(out[0].peak - out[1].peak) < 0.01);
  }
});

import { BufferAttribute, BufferGeometry } from "three";
import { laybyEdges } from "../../drive/roads/layby.ts";
function shoulder({
  width = 4,
  rise = 0,
  bank = false,
  across = false,
  hidden = false,
  raised,
} = {}) {
  const g = new BufferGeometry();
  const p = [];
  const lanes = [];
  for (const [x, z] of [
    [width, -5],
    [width + 3, -5],
    [width, 5],
    [width + 3, 5],
  ]) {
    p.push(
      ...(across
        ? [z / 69, (rise + 3) / 69, x / 69]
        : [x / 69, (rise + 3) / 69, z / 69]),
    );
    lanes.push(x === width ? -1.5 : 1.5, z, 1.5, 0);
  }
  g.setAttribute("position", new BufferAttribute(new Float32Array(p), 3));
  g.setAttribute("carriage", new BufferAttribute(new Float32Array(lanes), 4));
  g.setIndex([0, 1, 2, 1, 3, 2]);
  if (hidden) g.userData.groundFaces = [~0, ~3];
  else if (bank) g.userData.fillRanges = [0, 6];
  else g.userData.groundFaces = [0, 3];
  const candidate = laybyEdges(g, raised);
  return (dry = 26) => candidate?.({ x: 0, z: 0, nx: 1, nz: 0 }, 3, dry);
}

test("歩道の外は実在する地上の並行端だけを支持に使う", () => {
  const ok = shoulder();
  assert.equal(ok().fit, 1);
  assert.ok(Math.abs(ok().width - 4) < 0.0001);
  assert.equal(ok(4.3), undefined);
  assert.equal(ok(0), undefined);
  assert.equal(shoulder({ across: true })(), undefined);
  assert.equal(shoulder({ hidden: true })(), undefined);
  assert.equal(shoulder({ rise: 1.5 })(), undefined);
  assert.equal(shoulder({ rise: -2.5 })(), undefined);
  assert.equal(shoulder({ width: 12, rise: -1.7 })(), undefined);
  assert.equal(shoulder({ width: 12, rise: -1.7, bank: true })().fit, 1);
  assert.equal(
    shoulder({ width: 12, rise: -1.7, raised: () => 1 / 69 })().fit,
    1,
  );
  assert.equal(
    shoulder({
      width: 12,
      rise: -1.7,
      raised: (x) => (x === 0 ? 1 / 69 : 0),
    })(),
    undefined,
  );
  assert.equal(shoulder({ width: 18, rise: -1, bank: true })(), undefined);
});
