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

import { causewayRoutes } from "../../scripts/roads/bridge-routes.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";

test("盛土下の根から伸びる水平な樹冠の角も車体と接触しない", async () => {
  // Two actual planting cells, including a grazing contact at 2093.5 m.
  // These are deterministic render positions, not surveyed trees.
  const c = { ...causewayRoutes()[0], metres: 2042 };
  await inspectCourse(c, ({ g, height, length }) => {
    for (const [i, j, m] of [
      [-624, 1859, 2042.5],
      [-616, 1857, 2093.5],
    ]) {
      const seed = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0;
      const x = (i * 6 + ((seed >>> 9) % 49) * 0.1) / 69;
      const z = (j * 6 + ((seed >>> 22) % 49) * 0.1) / 69;
      const level = height(x, z);
      assert.ok((g.userData.deck(m / length) - level) * 69 > 4);
      assert.ok(!g.userData.nearLane(x, z, 0.4));
      assert.ok(g.userData.nearLane(x, z, 1.2), "樹冠の張り出し " + m);
    }
  });
});

import { clearance } from "../../drive/roads/clearance.ts";
test("車道より十分高い、または低い天面と角の外の樹木は残す", () => {
  // Same rotated square as on the road test. Put its farthest corner
  // near a centred trajectory, then move just the ground or the road.
  const x = -3695.9 / 69,
    z = 11143.9 / 69;
  const u = Math.cos(676),
    v = Math.sin(676);
  const reserved = (a, b, ground, deck) => {
    const sample = {
      x: x + (u * a - v * b) / 69,
      z: z + (v * a + u * b) / 69,
      offset: 0,
      dx: 1,
      dz: 0,
      width: 6,
    };
    return clearance([sample], false, () => false, undefined, {
      ground: () => ground / 69,
      deck: () => deck / 69,
    })(x, z, 1.2);
  };
  assert.equal(reserved(6.5, 6.5, 0.3, 5), true);
  assert.equal(reserved(6.5, 6.5, 4, 5), false);
  assert.equal(reserved(6.5, 6.5, 0.3, 10), false);
  assert.equal(reserved(9, 0, 0.3, 5), false);
});
