import { test } from "node:test";
import assert from "node:assert/strict";
import { bankWalk, section } from "../../scripts/roads/bank-walk.mjs";
import {
  landingRoutes,
  shoreRoutes,
} from "../../scripts/roads/shore-routes.mjs";
const pair = [...shoreRoutes(), ...landingRoutes()].filter((c) =>
  c.id.startsWith("shore-uruma-"),
);
for (const c of pair) {
  test(
    c.id + " 橋路面と歩行者用の盛土が端からの再読込で段差を作らない",
    async () => {
      const q = await bankWalk(c);
      const note = JSON.stringify({ ...q, profile: undefined });
      assert.ok(
        q.stages.every((s) => s[2] > 0 || s[3] > 0),
        note,
      );
      assert.ok(Math.max(q.worst, q.reversePeak) < 5, note);
      assert.ok(Math.max(q.delta, q.reverseChange) < 3.5, note);
      assert.ok(q.order < 0.002, note);
      if (c.mode === "walk") {
        assert.equal(q.support, 885);
        assert.equal(q.high, 885, note);
        assert.equal(q.open, 0, note);
        assert.equal(q.over, 0, note);
        assert.ok(q.peak < 0.09, note);
      }
    },
  );
}
test("東側の独立歩道を往復しても高さが同じ、補助情報の無い時は経路を保つ", async () => {
  const walk = pair.find((c) => c.id === "shore-uruma-walk"),
    rev = pair.find((c) => c.id === "shore-uruma-walk-rev");
  const a = await section(walk, { inspectSupport: true });
  const b = await section(rev, { inspectSupport: true });
  const gap = Math.max(
    ...a.profile.map((s, i) => Math.abs(s[3] - b.profile[i][3])),
  );
  assert.ok(gap < 0.025, String(gap));
  const off = await section(walk, {
    inspectSupport: true,
    offline: ["roads/b2/"],
  });
  assert.equal(a.length, off.length);
  assert.equal(a.levels.length, off.levels.length);
  assert.deepEqual(
    a.profile.map((r) => r.slice(0, 3)),
    off.profile.map((r) => r.slice(0, 3)),
  );
  const deck = (r) => r.profile.find((q) => q[0] === 850)[3];
  assert.ok(deck(a) > 3.2 && deck(a) < 3.7);
  assert.ok(deck(off) < 1);
});
