import test from "node:test";
import assert from "node:assert/strict";
import { coastShelf } from "../../drive/roads/coast-shelf.ts";
import { inspectCourse, sharedTerrain } from "../../scripts/roads/geometry.mjs";
import { pathAt, plan } from "../../scripts/roads/courses.mjs";
import { shoreRoutes } from "../../scripts/roads/shore-routes.mjs";
import { localSurfaces } from "../../scripts/roads/branch-contact.mjs";

const bank = Array.from({ length: 6 }, (_, i) => ({
  x: i * 1.02 + 0.5,
  z: 0.5,
  y: 20,
}));
const path = [bank[0], bank.at(-1)];
const low = () => 6 / 69;
const shoreline = (_x, z) => -(z + 0.5) * 69;
const cover = new Map();
for (let i = -4; i <= 10; i++)
  for (let j = -4; j <= 4; j++) cover.set(i * 65536 + j, 1);
function sample({
  nodes = bank,
  fixed = [],
  route = path,
  signed = shoreline,
  weight = () => 1,
} = {}) {
  return coastShelf(
    low,
    low,
    new Map([["test", { nodes, fixed }]]),
    cover,
    signed,
    weight,
    route,
  );
}

test("海岸の高い台地を保ち、水際や離れた海岸には高さを足さない", () => {
  const a = sample(),
    b = sample({ nodes: [...bank].reverse(), route: [...path].reverse() });
  assert.ok(a && b);
  assert.ok(sample({ route: bank.slice(0, 4) }));
  assert.ok(Math.abs(a(2.5, 0.5) * 69 - 20) < 0.001);
  for (let i = 0; i <= 110; i++) {
    const x = i / 16;
    for (const z of [-1, -0.5, -0.4, -0.33, 2.75]) assert.equal(a(x, z), low());
    for (const z of [-0.14, 0.01, 0.5, 1.1]) {
      assert.ok(Math.abs(a(x, z) - b(x, z)) * 69 < 0.001);
      assert.ok(Math.abs(a(x - 1e-7, z) - a(x + 1e-7, z)) * 69 < 0.001);
    }
  }
  // Two dry banks 69 m apart with a narrow inlet between them.
  const pair = sample({ signed: (_x, z) => 2 - 69 * Math.abs(z - 1) });
  assert.ok(pair && pair(2.5, 0.5) > low());
  assert.equal(pair(2.5, 1.5), low());
});

test("不連続な記録、離れた経路、対岸、低い隣道、絶対標高の固定を保護する", () => {
  for (const cfg of [
    { nodes: bank.slice(0, 4) },
    { nodes: bank.map((p) => ({ ...p, y: 11 })) },
    { route: path.map((p) => ({ ...p, z: 1 })) },
    { route: bank.slice(0, 2) },
    { route: bank.slice(0, 3) },
    { weight: () => 0 },
    { fixed: [{ x: 1.5, z: 3.5, y: 3 }] },
    { nodes: bank.concat({ x: 2.5, z: 1.5, y: 8 }) },
    { signed: (x) => Math.max(-69, 2 - Math.abs(x - 2.03) * 69) },
  ])
    assert.equal(sample(cfg), undefined);
});

test("東平安名崎の縦断を車と徒歩に共通で与え、路肩を支持する", async () => {
  for (const mode of ["walk", "car"]) {
    const c = shoreRoutes().find((q) => q.id === "shore-miyako-e-" + mode);
    const { route } = plan(c),
      { at, points } = pathAt(route);
    const old = sharedTerrain(c.area, points);
    const rev = sharedTerrain(c.area, [...points].reverse(), [], {
      hillside: true,
    });
    const m = 42;
    await inspectCourse(
      { ...c, metres: m },
      async (ctx) => {
        const { height, length, g } = ctx;
        for (let k = 0; k <= length; k += 5) {
          const { x, z } = at(k / length);
          assert.ok(Math.abs(height(x, z) - rev(x, z)) * 69 < 0.001);
        }
        // Applying the same coarse controls to the ribbon again can
        // carve a one-metre dip into an already shared surface.
        const count = g.attributes.position.count / 2 - 1;
        for (let k = 0; k <= count; k++) {
          const t = k / count,
            { x, z } = at(t);
          assert.ok(
            Math.abs((g.userData.deck(t) - height(x, z)) * 69 - 0.138) < 0.05,
          );
        }
        // GSI 5 m terrain at the projected centre, a check on the
        // shared relief, not a measurement of the pavement itself.
        for (const [k, h] of [
          [0, 20.49],
          [200, 19.94],
          [400, 21.85],
        ]) {
          const { x, z } = at(k / length);
          assert.ok(old(x, z) * 69 < 10);
          assert.ok(Math.abs(height(x, z) * 69 - h) < 2);
          assert.ok(
            Math.abs(g.userData.deck(k / length) * 69 - 0.138 - h) < 2.5,
          );
        }
        const {
          route: road,
          visible,
          ground,
          base,
        } = localSurfaces(ctx, m, 20);
        const dir = at((m + 0.25) / length)
          .sub(at((m - 0.25) / length))
          .normalize();
        for (const w of [0, -2.9, 2.9, 4.2]) {
          const x = w * dir.z,
            z = -w * dir.x,
            h = road(x, z, visible),
            y = ground(x, z);
          assert.ok(Number.isFinite(h) && y < h);
          assert.ok(base(x, z, h, y) < 0.27);
        }
      },
      { sharedHeight: true, hillside: true, trackArms: true },
    );
  }
});
