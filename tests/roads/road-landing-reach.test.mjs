import assert from "node:assert/strict";
import { test } from "node:test";
import { BufferGeometry, Float32BufferAttribute } from "three";
import { landingAt } from "../../drive/roads/landings.ts";
import { network } from "../../drive/roads/network.ts";
import { bridgeRoutes } from "../../scripts/roads/bridge-routes.mjs";
import { roadEnds, roadJoin } from "../../scripts/roads/short-road-check.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";

const cases = [
  ["warumi", "to", 29],
  ["geruma", "from", 23],
  ["geruma", "from", 29],
  ["kurima", "from", 29],
  ["sesoko", "to", 23],
  ["ikei", "from", 18.1],
];
for (const [key, side, d] of cases) {
  const id = "bridge-" + key + "-car";
  const c = bridgeRoutes().find((c) => c.id === id);
  for (const reverse of [false, true])
    test(
      c[side].name +
        " " +
        d +
        "m手前で発着しても同じ桁端に接続する " +
        (reverse ? "復" : "往"),
      async () => {
        const trip = roadEnds(c, [d]).find((t) => t.side === side);
        const { outer, m, sign, short } = trip;
        const query = reverse
          ? { ...short, from: short.to, to: short.from }
          : short;
        const options = { sharedHeight: reverse };
        let through;
        await inspectCourse(
          { ...outer, metres: m },
          async (ctx) => {
            const f = (m - sign * d) / ctx.length;
            await ctx.update(f);
            through = ctx.g.userData.deck(f) * 69;
          },
          options,
        );
        await inspectCourse(
          query,
          async (ctx) => {
            for (const f of [0.1, 0.85, 0.1]) {
              await ctx.update(f);
              const { y, step, soil, loose, missing } = roadJoin(
                ctx,
                trip,
                reverse,
              );
              assert.ok(
                Math.abs(y - through) < 0.8,
                JSON.stringify({ y, through }),
              );
              assert.ok(
                step < 0.07 && !soil && !loose && !missing,
                JSON.stringify({ step, soil, loose, missing }),
              );
              assert.equal(ctx.g.userData.bridgeCount, 0);
            }
          },
          options,
        );
      },
    );
}

test("遠い橋の取付で直進を確認できない分岐・別構造・欠測を採用しない", () => {
  const span = {
    way: 11,
    section: [6, 0.5, 1, 1, 0],
    line: [
      [0, 0, 0],
      [128, 0, 69],
    ],
    grade: [
      [0, 8, 0],
      [69, 8, 0],
    ],
  };
  const bridge = [
    7,
    0,
    0,
    1,
    0,
    1,
    { start: 8, layer: 1 },
    { span, start: 0, end: 69 },
  ];
  const x = -24 / 69;
  const front = [7, 0, 0, x, 0, 0, { start: 8, end: 9 }];
  const next = [7, x, 0, -1, 0, 0, { start: 9 }];
  const tee = [4, x, 0, x, 1, 0, { start: 9 }];
  const g = new BufferGeometry();
  const p = [];
  for (let i = 0; i < 12; i++)
    for (const side of [-1, 1]) p.push((-29 - i) / 69, 0, (3 * side) / 69);
  g.setAttribute("position", new Float32BufferAttribute(p, 3));
  const hit = (...arms) =>
    landingAt(g, span, network([bridge, front, ...arms]), 0, 1);
  assert.equal(hit(next), undefined);
  g.userData.relief = new Float32Array(12);
  assert.ok(Math.abs(hit(next, tee)?.setback - 29) < 1e-4);
  assert.equal(hit(next, [7, x, 0, -1, 0.2, 0, { start: 9 }]), undefined);
  assert.equal(hit(next, tee, [4, x, 0, x, -1, 0, { start: 9 }]), undefined);
  assert.equal(
    hit(next, [...tee.slice(0, 6), { start: 9, layer: 1 }]),
    undefined,
  );
  assert.equal(hit([6, ...next.slice(1)], tee), undefined);
  assert.equal(hit([...next.slice(0, 6), { start: 11 }], tee), undefined);
  assert.equal(
    hit([...next.slice(0, 6), { start: 9, foot: 1 }], tee),
    undefined,
  );
});
