import { test } from "node:test";
import assert from "node:assert/strict";
import { gradeRoutes } from "../../scripts/roads/grade-routes.mjs";
import { facets } from "../../scripts/roads/facet.mjs";
import { courses } from "../../scripts/roads/courses.mjs";
import { throughRoutes } from "../../scripts/roads/tunnel-routes.mjs";
import { routeSpace } from "../../scripts/roads/route-space.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { overlaps } from "../../scripts/roads/overlap.mjs";
const pins = gradeRoutes();
for (const id of ["bend-via-walk", "bend-via-walk-rev"]) {
  test(
    id + " 高架下の急角度の曲がりで路面が立ち上がらず、身体を支える",
    async () => {
      const c = pins.find((p) => p.id === "deck-" + id);
      const s = await inspectCourse(c, (ctx) => facets(ctx));
      assert.ok(s.worst < 21, JSON.stringify(s));
      assert.equal(s.missing, 0, JSON.stringify(s));
      assert.ok(s.heightGap < 0.146, JSON.stringify(s));
    },
  );
  test(id + " 合流相手の白線が案内線より上に飛び出さない", async () => {
    const c = pins.find((p) => p.id === "deck-" + id);
    const s = await inspectCourse(c, (ctx) => overlaps(ctx));
    assert.ok(s.n > 4000);
    assert.equal(s.guide, 0, JSON.stringify(s));
    assert.equal(s.over, 0, JSON.stringify(s));
  });
}

for (const id of [
  "hill-top-walk",
  "hill-top-walk-rev",
  "farm-top-walk",
  "farm-top-walk-rev",
]) {
  test(id + " 歩行時に橋の防護柵へ肩が当たらない", async () => {
    const c = pins.find((p) => p.id === "deck-" + id);
    const s = await routeSpace(c);
    assert.ok(s.n > 400);
    assert.equal(s.hits, 0, JSON.stringify(s.contacts));
  });
}

for (const id of [
  "nago",
  "shuri",
  "deck-bend-via-walk",
  "deck-bend-via-walk-rev",
  "coast-walk-rev",
]) {
  test(id + " 歩道の出入りで縁石が脛に刺さらない", async () => {
    const c = [...courses, ...pins, ...throughRoutes()].find(
      (p) => p.id === id,
    );
    const s = await routeSpace(c);
    const hits = s.contacts.filter((q) => q.kind === "road-details");
    assert.deepEqual(hits, []);
  });
}
