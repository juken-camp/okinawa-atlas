import assert from "node:assert/strict";
import { test } from "node:test";
import { BufferGeometry, Float32BufferAttribute } from "three";
import { landingAt } from "../../drive/roads/landings.ts";
import { network } from "../../drive/roads/network.ts";
import { bridgeRoutes } from "../../scripts/roads/bridge-routes.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { roadEnds, roadJoin } from "../../scripts/roads/short-road-check.mjs";

const route = bridgeRoutes().find((c) => c.id === "bridge-aka-car");
for (const trip of roadEnds(route, [80, 106, 110, 115, 118], 128).filter(
  (t) => t.side === "to",
)) {
  for (const reverse of [false, true])
    test(`阿嘉島の四差路に続く取付 ${trip.d} m ${reverse ? "復" : "往"}`, async () => {
      const { short } = trip;
      const query = reverse
        ? { ...short, from: short.to, to: short.from }
        : short;
      await inspectCourse(
        query,
        async (ctx) => {
          for (const f of [0.13, 0.91, 0.13]) {
            await ctx.update(f);
            const row = roadJoin(ctx, trip, reverse);
            const { missing, loose, soil, above, step } = row;
            assert.ok(
              !missing && !loose && !soil && !above && step < 0.07,
              JSON.stringify(row),
            );
            assert.equal(ctx.g.userData.bridgeCount, 0);
          }
        },
        { sharedHeight: reverse },
      );
    });
}

test("左右に従道がある時は両側で同じ車線構成と明確な直進を確認する", () => {
  const span = {
    way: 51,
    section: [7, 1, 1, 0, 0],
    line: [
      [0, 0, 0],
      [128, 0, 69],
    ],
    grade: [
      [0, 6, 0],
      [69, 6, 0],
    ],
  };
  const bridge = [
    7,
    0,
    0,
    1,
    0,
    65,
    { start: 2, layer: 1 },
    { span, start: 0, end: 69 },
  ];
  const u = -42 / 69;
  const main = [7, 0, 0, u, 0, 64, { start: 2, end: 3 }];
  const exit = [7, u, 0, -1, 0, 64, { start: 3 }];
  const a = [5, u, 0, u + 0.015, 0.25, 0, { start: 3 }];
  const b = [5, u, 0, u, -0.24, 0, { start: 3 }];
  const g = new BufferGeometry(),
    p = [];
  for (let i = 0; i < 12; i++)
    for (const side of [-1, 1]) p.push((-46 - i) / 69, 0, (3 * side) / 69);
  g.setAttribute("position", new Float32BufferAttribute(p, 3));
  g.userData.relief = new Float32Array(12);
  const hit = (front, through, l, r) =>
    landingAt(g, span, network([bridge, front, through, l, r]), 0, 1);
  const tag = (e, bits) => [...e.slice(0, 5), bits, e[6]];
  assert.ok(Math.abs(hit(main, exit, a, b)?.setback - 46) < 1e-4);
  assert.equal(hit(tag(main, 0), tag(exit, 0), a, b), undefined);
  assert.equal(hit(main, tag(exit, 32), a, b), undefined);
  assert.equal(hit(main, tag(exit, 66), a, b), undefined);
  assert.equal(hit(main, exit, tag(a, 2), b), undefined);
  assert.equal(
    hit(main, exit, a, [5, u, 0, u - 0.015, 0.23, 0, { start: 3 }]),
    undefined,
  );
  assert.equal(hit(main, exit, a, [7, ...b.slice(1)]), undefined);
  assert.equal(
    hit(main, exit, a, [...b.slice(0, 6), { start: 3, layer: 1 }]),
    undefined,
  );
  assert.equal(hit(main, [...exit.slice(0, 6), { start: 4 }], a, b), undefined);
  assert.equal(
    hit(main, [...exit.slice(0, 4), 0.09, ...exit.slice(5)], a, b),
    undefined,
  );
});
