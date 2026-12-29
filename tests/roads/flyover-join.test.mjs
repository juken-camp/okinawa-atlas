import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { courses } from "../../scripts/roads/courses.mjs";
import { outsideGrades } from "../../scripts/roads/end-slopes.mjs";
import { beamEnd } from "../../drive/roads/viaduct.ts";
import { bankContact } from "../../scripts/roads/bank-contact.mjs";
import { deckJoints } from "../../scripts/roads/deck-joints.mjs";
import { gradeRoutes } from "../../scripts/roads/grade-routes.mjs";

for (const m of [596, 936, 1021]) {
  test(
    "糸満の高架 " + m + " m 合流・分岐の両側で路床に急な折れを作らない",
    async () => {
      const c = courses.find((c) => c.id === "itoman");
      await inspectCourse({ ...c, metres: m }, async (ctx) => {
        const t = m / ctx.length;
        for (const d of [0, -92, 92, 0]) {
          await ctx.update((m + d) / ctx.length);
          const r = outsideGrades(ctx, t, true);
          assert.ok(r.n > 40);
          assert.equal(r.over, 0, JSON.stringify(r.failures[0]));
        }
      });
    },
  );
}

test("片側の防護壁を開ける橋端で側壁の蓋と桁が反対側まで伸びない", () => {
  for (const count of [1, 2, 4]) {
    const faces = [];
    const first = 11,
      last = first + 19 + count * 10;
    const caps = [];
    beamEnd({ faces, cap: (...row) => caps.push(row) }, first, count);
    assert.equal(caps.length, count);
    assert.ok(faces.length > 30);
    for (let i = 0; i < faces.length; i += 3) {
      const t = faces.slice(i, i + 3);
      assert.ok(Math.min(...t) >= first && Math.max(...t) <= last);
      if (Math.min(...t) < first + 6 || Math.max(...t) > last - 6)
        assert.ok(Math.max(...t) - Math.min(...t) <= 6);
    }
  }
});
test("高架を出た先で地面と車道の間に実在する支持面があり、外すと浮きを検出する", async () => {
  const c = courses.find((c) => c.id === "itoman");
  await inspectCourse({ ...c, metres: 1106 }, async (ctx) => {
    const t = 1106 / ctx.length;
    await ctx.update(t);
    const mesh = ctx.scene.getObjectByName("road-steel");
    const withSteel = bankContact(ctx, t);
    mesh.visible = false;
    const withoutSteel = bankContact(ctx, t);
    assert.ok(withoutSteel.drop > 4.5);
    assert.equal(withSteel.drop, withoutSteel.drop);
    assert.ok(withSteel.gap <= 1.1);
    assert.equal(withoutSteel.gap, withoutSteel.drop);
    assert.ok(withSteel.unsupported + 80 < withoutSteel.unsupported);
  });
});

for (const [id, m, joints] of [
  ["itoman", 482, 4],
  ["itoman", 611, 2],
  ["deck-town-base-walk", 113, 3],
  ["deck-slope-base-car", 133, 7],
  ["deck-bend-via-walk", 184, 16],
]) {
  test(
    id + " " + m + " m 同じ高架の前後で隣の床版と段差を作らない",
    async () => {
      const c = [...courses, ...gradeRoutes()].find((q) => q.id === id);
      await inspectCourse({ ...c, metres: m }, async (ctx) => {
        const t = m / ctx.length;
        await ctx.update(t);
        const r = await deckJoints(ctx, t);
        assert.equal(r.missing, 0);
        assert.ok(r.joints >= joints);
        assert.equal(r.over, 0, JSON.stringify(r));
      });
    },
  );
}
