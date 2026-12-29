import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { bankContact } from "../../scripts/roads/bank-contact.mjs";
import {
  easeBranches,
  FIXED,
  FREE,
  STRUCTURE,
} from "../../drive/roads/branch-grades.ts";
import { outsideGrades } from "../../scripts/roads/end-slopes.mjs";
import { courses } from "../../scripts/roads/courses.mjs";
import { throughRoutes } from "../../scripts/roads/tunnel-routes.mjs";

const list = [...courses, ...throughRoutes()];
for (const [id, m] of [
  ["coast-walk-rev", 5696],
  ["coast-walk-rev", 3486],
  ["itoman", 1106],
  ["shuri", 3061],
]) {
  test(
    id + " " + m + " m 横道の路面が斜面に沿って急に立ち上がらない",
    async () => {
      const c = list.find((c) => c.id === id);
      await inspectCourse({ ...c, metres: m }, async (ctx) => {
        let expected;
        for (const add of [0, 86, -86, 0]) {
          await ctx.update((m + add) / ctx.length);
          const r = outsideGrades(ctx, m / ctx.length, true);
          assert.ok(r.n > 4);
          assert.ok(
            r.peak < 30,
            "最大 " + r.peak + "% " + JSON.stringify(r.failures.slice(0, 1)),
          );
          assert.ok(r.bad < 12, ">21%の投影面積 " + r.bad);
          if (add === 0) {
            const contact = bankContact(ctx, m / ctx.length);
            assert.ok(contact.samples >= 90);
            assert.equal(contact.covered, 0, JSON.stringify(contact));
            // The raw terrain is now below real supports on the elevated
            // approach. Keep the original 1.1 m limit on open air there
            // and everywhere else, with or without the steel batch.
            assert.ok(contact.gap <= 1.1, JSON.stringify(contact));
            if (contact.drop > 1.1) {
              // A raised approach must have real support beneath every
              // sampled point, with a smaller maximum gap than on soil.
              assert.equal(contact.unsupported, 0, JSON.stringify(contact));
              assert.ok(contact.gap <= 0.65, JSON.stringify(contact));
            }
            if (expected) assert.deepEqual(contact, expected);
            expected = contact;
          }
        }
      });
    },
  );
}

test("接道面を固定し、共有する角は同じ高さに戻して別層を動かさない", () => {
  const section = [0, 0, 0, 0, 0, 3, 4, 3, 0, 4, 4, 3];
  const p = [
    ...section,
    4,
    3,
    0,
    4,
    4,
    3,
    8,
    4,
    0,
    8,
    5,
    3,
    0,
    6,
    0,
    0,
    7,
    3,
    4,
    8,
    0,
    4,
    9,
    3,
  ].map((n) => n / 69);
  const before = p.slice();
  const state = [
    FIXED,
    FIXED,
    FREE,
    FREE,
    FREE,
    FREE,
    FREE,
    FREE,
    STRUCTURE,
    STRUCTURE,
    STRUCTURE,
    STRUCTURE,
  ];
  const ids = [0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7, 8, 9, 10, 10, 9, 11];
  const cuts = easeBranches(p, ids, state, [0, 2, 4, 6, 8, 10], () => 6 / 69);
  assert.deepEqual(p.slice(0, 6), before.slice(0, 6));
  assert.deepEqual(p.slice(24), before.slice(24));
  assert.deepEqual(p.slice(6, 12), p.slice(12, 18));
  assert.ok(Math.max(p[7], p[10]) * 69 < 0.8);
  assert.equal(cuts.length, 16);
  for (let i = 0; i < p.length; i++)
    if (i % 3 !== 1) assert.equal(p[i], before[i]);
});
test("短い対角線でも固定辺の勾配を差し引き、横断側を緩める", () => {
  const p = [0, 0, 0, 4, 0.4, 0, 2.5, 2, 0.15].map((n) => n / 69);
  easeBranches(p, [0, 1, 2], [FIXED, FIXED, FREE], [], () => 0);
  const dz = (p[7] * 69 - 0.25) / 0.15;
  assert.ok(Math.hypot(0.1, dz) < 0.181);
});
