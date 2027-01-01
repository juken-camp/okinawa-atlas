import { test } from "node:test";
import assert from "node:assert/strict";
import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three";
import {
  BRIDGE,
  NO_WALK,
  UNPAVED,
  vergePlan,
} from "../../drive/street-profile.ts";
import { reserveFootpath } from "../../drive/roads/walk-garden.ts";

function reserved(
  i,
  { w = 6, seed = 0, bits = 0, space = 1.22, side = -1, under = 0 } = {},
) {
  const g = new BufferGeometry(),
    n = 2 * i + 40;
  const at = (t) =>
    new Vector3(0, 0, (seed + Math.max(0, Math.min(1, t)) * n) / 69);
  const row = (v) =>
    new Float32BufferAttribute(new Float32Array((n + 1) * 2).fill(v), 1);
  g.userData = {
    deck: () => 0,
    look: 6 / n,
    tags: new Uint16Array(n + 1).fill(bits),
    under: new Uint8Array(n + 1).fill(under),
  };
  g.setAttribute("roadWidth", row(w));
  g.setAttribute("offsetM", row(side * (w / 2 + 1.43 - space)));
  const slots = new Set([1]);
  reserveFootpath(g, at, n, 2 * i, slots);
  g.dispose();
  assert.ok(slots.has(1));
  assert.ok(!slots.has(i * 3 + 1));
  return slots.has(i * 3 - 1);
}

test("演出用の街路樹の低い幹が歩行者に張り出す場合だけを除外", () => {
  for (const i of [3, 21, 39, 73, 105, 123]) {
    assert.equal(reserved(i), true);
    assert.equal(reserved(i, { space: 1.92 }), false);
    assert.equal(reserved(i, { side: 1 }), false);
    assert.equal(reserved(i, { bits: BRIDGE }), false);
    assert.equal(reserved(i, { under: 1 }), false);
  }
  for (const bits of [NO_WALK, UNPAVED])
    assert.equal(reserved(3, { bits, space: 2.75 }), false);
  for (const i of [99, 13, 63]) {
    assert.equal(reserved(i), true);
    assert.equal(reserved(i, { space: 2.1 }), false);
    assert.equal(reserved(i, { side: 1 }), false);
  }
  assert.equal(reserved(4), false); // Between planting slots.
});

test("区域判定によって街灯や花壇になる位置を残す", () => {
  for (const [i, seed, w, other] of [
    [147, 19, 5.5, "bed"],
    [482, 1, 8, "light"],
  ]) {
    assert.ok(vergePlan("urban", 0, w, -1, i, seed).tree);
    assert.ok(vergePlan("park", 0, w, -1, i, seed)[other]);
    assert.equal(reserved(i, { seed, w }), false);
  }
});
