import { test } from "node:test";
import assert from "node:assert/strict";
import { centre, runModel, segment } from "../../scripts/roads/model.mjs";

const near = (g) => (x, z, r) =>
  g.userData.nearLane(centre + x / 69, centre + z / 69, r);
test("通行中のトンネル内では地上の植生と器具が内壁を横切らない", async () => {
  await runModel({
    rows: [segment(16, -45, 0, 45, 0)],
    inspect: ({ g }) => {
      const occupied = near(g);
      assert.equal(g.userData.under[30], 1);
      assert.equal(occupied(0, 0, 0.4), true);
      assert.equal(occupied(0, -3.55, 0.4), true);
      assert.equal(occupied(0, 7.1, 0.4), false);
      assert.equal(occupied(-0.66, 6.1, 1.2), true);
      assert.equal(occupied(0, 15, 1.2), false);
    },
  });
});
test("通行しない別層のトンネルを地上の道路や植生の禁止帯にしない", async () => {
  await runModel({
    rows: [segment(6, -45, 0, 45, 0), segment(17, 0, -38, 0, 38)],
    inspect: ({ g }) => {
      const occupied = near(g);
      assert.equal(occupied(4, 3.35, 0.4), true);
      assert.equal(occupied(4, 4.1, 0.4), false);
      assert.equal(occupied(0, 21, 1.2), false);
      assert.equal(occupied(0, -22, 0.4), false);
    },
  });
});
test("屋外では植生の張り出しだけに余白を取り、離れた植生や路側物は残す", async () => {
  await runModel({
    rows: [segment(6, -45, 0, 45, 0)],
    inspect: ({ g }) => {
      const occupied = near(g);
      assert.equal(occupied(0.2, 4.8, 1.2), true);
      assert.equal(occupied(0.2, 4.8, 0.36), false);
      assert.equal(occupied(0.2, 13, 1.2), false);
    },
  });
});

import { vergePlan } from "../../drive/street-profile.ts";
test("狭い街路では車側の低い枝だけを避け、同じ種で十分な離隔や別の植栽を許す", () => {
  const plans = (width, side, i) => vergePlan("urban", 64, width, side, i, 128);
  assert.equal(plans(5.4, 1, 2).tree, false);
  // At this very block the wide verge has a bed, not an open tree slot.
  assert.equal(plans(8.8, 1, 2).bed, true);
  for (const block of [52, 172]) {
    assert.equal(plans(5.4, 1, block).tree, false);
    assert.equal(plans(8.8, 1, block).tree, true);
  }
  assert.equal(plans(5.4, -1, 2).tree, true);
  assert.equal(plans(5.4, 1, 12).tree, true);
});
