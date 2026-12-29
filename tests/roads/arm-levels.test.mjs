import assert from "node:assert/strict";
import { test } from "node:test";
import { sampleJoints } from "../../scripts/roads/arm-levels.mjs";
import { courses } from "../../scripts/roads/courses.mjs";
import { throughRoutes } from "../../scripts/roads/tunnel-routes.mjs";

const list = [...courses, ...throughRoutes()];
for (const [id, m] of [
  ["coast-walk-rev", 5782.803587],
  ["coast-walk-rev", 13091],
  ["coast-walk-rev", 3486],
  ["coast-walk-rev", 2891],
  ["shuri", 2466],
]) {
  test(
    id + " " + m + " m 平面の分岐で切土の高さを全ての腕に引き継ぐ",
    async () => {
      const { points } = await sampleJoints(
        list.find((x) => x.id === id),
        { first: m, last: m + 1 },
      );
      const free = points.filter((x) => x.group === "free");
      assert.ok(free.some((x) => x.a.length >= 3));
      for (const p of free) {
        assert.notEqual(p.gap, null);
        assert.ok(p.gap < 0.19, JSON.stringify(p));
      }
    },
  );
}
