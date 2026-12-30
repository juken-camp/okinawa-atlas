import { test } from "node:test";
import assert from "node:assert/strict";
import { courses } from "../../scripts/roads/courses.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { capSamples } from "../../scripts/roads/walk-ends.mjs";
import { levelGround } from "../../scripts/roads/level-ground.mjs";
import levels from "../../drive/roads/level-ground.json" with { type: "json" };
import { restoreShape } from "../../drive/roads/ground.ts";

test("粗い標高と既存の市街地DEMを照合して上限を再現する", () => {
  assert.deepEqual(levels, levelGround());
});

test("上限を与えた地点でも負の補正と非対象区間を保つ", () => {
  const shift = Float64Array.from({ length: 301 }, (_, i) =>
    i < 125 ? -4 : 3,
  );
  const strength = new Float64Array(shift.length).fill(1);
  const old = restoreShape(shift, 1.5, strength);
  const limits = new Float32Array(shift.length).fill(Infinity);
  limits.fill(0, 0, 200);
  const next = restoreShape(shift, 1.5, strength, limits);
  assert.ok(old[150] > 0.1 && Math.abs(next[150]) < 1e-12);
  assert.ok(old[40] < 0);
  assert.deepEqual(next.slice(0, 90), old.slice(0, 90));
  for (let i = 225; i < next.length; i++)
    assert.ok(Math.abs(next[i] - old[i]) < 1e-12);
});

for (const sharedHeight of [false, true]) {
  test(
    "那覇の平地で接続歩道を残し、角の敷地から離さない" +
      (sharedHeight ? "（共通標高）" : ""),
    async () => {
      const c = courses.find((r) => r.id === "naha");
      const m = 960.337;
      await inspectCourse(
        { ...c, metres: m },
        async (ctx) => {
          await ctx.update(m / ctx.length);
          const hits = capSamples(ctx, m).filter(
            (q) => Math.hypot(q.x + 86.29, q.z + 67.36) < 3,
          );
          assert.ok(hits.length >= 9, "missing corner walk " + hits.length);
          assert.ok(
            hits.some((q) => q.width > 0.7),
            "missing clear width",
          );
          assert.deepEqual(
            hits.filter((q) => q.ground > 0.23 || q.ground < -0.03),
            [],
          );
        },
        { trackArms: true, sharedHeight },
      );
    },
  );
}
