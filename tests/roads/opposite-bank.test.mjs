import assert from "node:assert/strict";
import { test } from "node:test";
import { BufferGeometry, Float32BufferAttribute } from "three";
import { BRIDGE } from "../../drive/street-profile.ts";
import { network } from "../../drive/roads/network.ts";
import {
  registerShore,
  protectShore,
  shoreTrim,
  coastalBank,
  shoreDistance,
} from "../../drive/roads/foreshore.ts";
import { withEarthwork } from "../../drive/roads/earthwork-field.ts";
import anchors from "../../drive/roads/shore-fixtures.json" with { type: "json" };
import { channelRoutes } from "../../scripts/roads/channel-routes.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { oppositeBank } from "../../scripts/roads/opposite-bank.mjs";
import { shoreContact } from "../../scripts/roads/shore-contact.mjs";

function inlet(x = 1, z = 1.8, earth = false) {
  const g = new BufferGeometry(),
    pos = [];
  for (let i = 0; i <= 80; i++)
    for (const side of [-1, 1])
      pos.push(x - 1 + i / 40, 0.12, z - 0.94 + 0.1 * side);
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  const deck = () => 0.12,
    h = () => 6 / 69;
  Object.assign(g.userData, {
    deck,
    tags: new Uint16Array(81),
    under: new Uint8Array(81),
  });
  const coast = [];
  for (let i = -3; i < 3; i++)
    coast.push(x + i, z - 0.6, 1, 0, x + i + 1, z, -1, 0);
  const height = earth ? withEarthwork(h, [() => 0.01]) : h;
  assert.ok(registerShore(g, 138, new Map([["one", { coast }]]), height));
  function protect(lines = [], walls = [], utilities) {
    protectShore(deck, network(lines), walls, utilities);
  }
  protect();
  function sample(m) {
    const q = new Float32BufferAttribute([0, h(), 0], 3);
    shoreTrim(deck, [x], [z + m / 69], 0, 0)(q, []);
    return q.getY(0) * 69;
  }
  return { deck, x, z, h, protect, sample };
}

test("水路の反対側は乾いた法面で水面へ戻り、共有盛土の高さは保持する", () => {
  const { sample } = inlet();
  assert.equal(sample(-2), 0);
  assert.ok(sample(2) < 0.5);
  assert.ok(sample(5) > 2 && sample(5) < 3.5);
  assert.ok(sample(10) > 5.99);
  assert.ok(inlet(1, 1.8, true).sample(2) > 5.99);
});

test("対岸の道路・橋台・建物・電柱と記録された植栽は支えを残す", () => {
  const { deck, x, z, h, protect, sample } = inlet();
  const p = z + 2 / 69;
  const street = (from, bits = 0) => [
    [5, from, p, x + 1, p, bits, bits ? { layer: 1 } : undefined],
  ];
  for (const args of [
    [street(x - 1)],
    [street(x - 8 / 69, BRIDGE)],
    [[], [[x - 0.2, p, x + 0.2, p]]],
    [[], [], [[[x, p]], []]],
  ]) {
    protect(...args);
    assert.ok(sample(2) > 5.99);
  }
  protect(street(x - 1, BRIDGE));
  assert.ok(sample(2) < 0.5);
  protect();
  assert.equal(coastalBank(deck, x, z + 5 / 69, h), true);
  assert.equal(coastalBank(deck, x, z + 13 / 69, h), false);
  const [a, b] = anchors.find((v) => v.length === 4);
  const root = inlet(a / 690, b / 690 - 2 / 69);
  assert.ok(shoreDistance(root.deck)(root.x, root.z + 2 / 69) < 0);
  assert.ok(root.sample(2) > 5.99);
});

test("慶留間島の向こう岸で、植栽と建物の下を残し、切り立った面を減らす", async () => {
  const c = channelRoutes().find((r) => r.id === "channel-geruma-walk");
  await inspectCourse(c, async (ctx) => {
    await ctx.update(ctx.t);
    const result = oppositeBank(ctx, ctx.t * ctx.length);
    assert.ok(result.n > 1000);
    assert.equal(result.exposedWall, 0, JSON.stringify(result));
    const supports = shoreContact(ctx, ctx.t, 150);
    assert.ok(supports.walls.length > 100);
    assert.deepEqual(supports.unsupported, []);
  });
});
