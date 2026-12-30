import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { shoreRoutes } from "../../scripts/roads/shore-routes.mjs";
import { surfaceAt } from "../../scripts/roads/contact.mjs";

// Public junctions on either side of the same bridge. OSM © contributors.
const north = { lon: 127.7472049, lat: 26.3681242, name: "北側交差点" };
const south = { lon: 127.7485728, lat: 26.3620921, name: "南側交差点" };
const a = { lon: 127.7482328, lat: 26.3644934, name: "比謝川北" };
const b = { lon: 127.7483032, lat: 26.3636831, name: "比謝川南" };
const bank = shoreRoutes().find((c) => c.id === "shore-central-walk");
const x0 = -41107 / 128,
  z0 = 13888 / 128,
  d = Math.hypot(13, 169),
  dx = 13 / d,
  dz = 169 / d;

async function heights(course, sharedHeight = false) {
  return inspectCourse(
    course,
    async (ctx) => {
      const { length, scene } = ctx;
      await ctx.update(course.metres / length);
      const branch = scene.children.find(
        (o) => o.geometry?.attributes?.carriage,
      );
      const road = surfaceAt(branch.geometry, x0, z0);
      const main = surfaceAt(ctx.g, x0, z0);
      const profile = [];
      for (let m = 2; m < 90; m++) {
        const x = m * dx,
          z = m * dz;
        const y = road(x, z);
        assert.ok(Number.isFinite(y));
        if (course !== bank) {
          const belt = main(x, z);
          assert.ok(Math.abs(belt - y) < 0.12, JSON.stringify({ m, belt, y }));
        }
        profile.push(y);
      }
      return profile;
    },
    { sharedHeight, portalPairs: true },
  );
}

test("比謝川大橋で地面の補正が橋の中央を谷にしない", async () => {
  const reference = await heights({
    ...bank,
    from: a,
    to: b,
    mode: "car",
    metres: 12,
  });
  for (const shared of [false, true]) {
    for (const c of [
      { ...bank, from: north, to: south, mode: "car", metres: 450 },
      { ...bank, from: south, to: north, metres: 238 },
      bank,
    ]) {
      const road = await heights(c, shared);
      const delta = Math.max(...road.map((y, i) => Math.abs(y - reference[i])));
      const grade = Math.max(
        ...road.slice(1).map((y, i) => Math.abs(y - road[i])),
      );
      assert.ok(
        delta < 0.15 && grade < 0.025,
        JSON.stringify({ mode: c.mode, shared, delta, grade }),
      );
    }
  }
});

test("岸の残差補正は登録した橋と短い取り付け区間だけで抑える", async () => {
  const { groundField } = await import("../../drive/roads/ground.ts");
  const page = { nodes: [], fixed: [], coast: [] };
  assert.equal(groundField(new Map()).deckWeight, undefined);
  const { deckWeight } = groundField(new Map([["7002-3473", page]]));
  const weight = (m, r) =>
    deckWeight(x0 + (m * dx + r * dz) / 69, z0 + (m * dz - r * dx) / 69);
  for (const r of [-6.4, 0, 6.4]) {
    assert.equal(weight(0, r), 0);
    assert.equal(weight(90, r), 0);
    assert.ok(weight(-32, r) > 0 && weight(-32, r) < 1);
    assert.equal(weight(-60, r), 1);
    assert.equal(weight(151, r), 1);
  }
  for (const sign of [-1, 1]) {
    assert.ok(weight(45, sign * 20) > 0 && weight(45, sign * 20) < 1);
    assert.equal(weight(45, sign * 45), 1);
  }
});
