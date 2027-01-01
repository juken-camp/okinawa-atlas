import { test } from "node:test";
import assert from "node:assert/strict";
import { BufferGeometry, Float32BufferAttribute } from "three";
import { landingAt } from "../../drive/roads/landings.ts";
import { network } from "../../drive/roads/network.ts";
import {
  roadApproaches,
  roadEnds,
  roadJoin,
} from "../../scripts/roads/short-road-check.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
for (const [key, side, d] of [
  ["kouri", "from", 8.8],
  ["geruma", "from", 26.2],
  ["aka", "to", 26.2],
  ["ikei", "to", 26.2],
]) {
  const course = roadApproaches().find(
    (c) => c.id === "bridge-" + key + "-car",
  );
  for (const reverse of [false, true])
    test(
      key +
        " " +
        side +
        " " +
        d +
        "m 節点近くの発着 " +
        (reverse ? "復" : "往"),
      async () => {
        const t = roadEnds(course, [d]).find((t) => t.side === side);
        const { short } = t;
        await inspectCourse(
          reverse ? { ...short, from: short.to, to: short.from } : short,
          async (ctx) => {
            for (const f of [0.92, 0.08]) {
              await ctx.update(f);
              const s = roadJoin(ctx, t, reverse);
              assert.ok(
                s.step < 0.07 && !s.loose && !s.missing && !s.soil,
                JSON.stringify(s),
              );
              assert.equal(ctx.g.userData.bridgeCount, 0);
            }
          },
          { sharedHeight: reverse },
        );
      },
    );
}

test("節点のわずか手前でも、別の道路・曲がる側の腕には橋の高さを与えない", () => {
  const span = {
    way: 1,
    section: [6, 1, 1, 1, 1],
    line: [
      [0, 0, 0],
      [128, 0, 69],
    ],
    grade: [
      [0, 7, 0],
      [69, 7, 0],
    ],
  };
  const deck = [
    7,
    0,
    0,
    1,
    0,
    1,
    { start: 8, layer: 1 },
    { span, start: 0, end: 69 },
  ];
  const tip = -24 / 69,
    slope = 0.2;
  const entry = [7, 0, 0, tip, 0, 0, { start: 8, end: 9 }];
  const next = [7, tip, 0, tip - 1, slope, 0, { start: 9 }];
  const spur = [6, tip, 0, tip, 1, 0, { start: 9 }];
  const g = new BufferGeometry();
  const p = [];
  for (let i = 0; i < 12; i++) {
    const m = i / Math.hypot(1, slope);
    for (const side of [-1, 1])
      p.push(tip + (0.09 - m) / 69, 0, (m * slope + 3 * side) / 69);
  }
  g.setAttribute("position", new Float32BufferAttribute(p, 3));
  g.userData.relief = new Float32Array(12);
  const hit = (...arms) =>
    landingAt(g, span, network([deck, entry, spur, ...arms]), 0, 1);
  assert.ok(Math.abs(hit(next)?.setback - 23.91) < 1e-4);
  assert.equal(hit([...next.slice(0, 6), { start: 10 }]), undefined);
  const unlinked = [7, tip + 0.01, -0.002, tip - 1, slope, 0, { start: 11 }];
  assert.equal(hit(next, unlinked), undefined);
  const n = [
    7,
    tip,
    0,
    tip - 0.45 / 69,
    (0.45 * slope) / 69,
    0,
    { start: 9, end: 13 },
  ];
  const follow = [7, n[3], n[4], tip - 1, slope, 0, { start: 13 }];
  assert.equal(hit(n, follow), undefined);
  assert.equal(hit([6, ...next.slice(1)]), undefined);
  assert.equal(hit([7, tip, 0, tip - 0.25, 0.9, 0, { start: 9 }]), undefined);
});
