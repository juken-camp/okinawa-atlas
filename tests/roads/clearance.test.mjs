import { test } from "node:test";
import assert from "node:assert/strict";
import { audit, inspectCourse } from "../../scripts/roads/geometry.mjs";
import { selected } from "../../scripts/roads/courses.mjs";

test("走行目線が曲がりで路面から外れず、地表が路面を覆わない", async () => {
  for (const c of selected()) {
    const r = await inspectCourse(c, audit);
    for (const status of ["offMesh", "deckMismatch", "buried", "jump"])
      assert.equal(
        r[status],
        0,
        c.id +
          " " +
          status +
          " " +
          r[status] +
          "/" +
          (status === "jump" ? r.approach : r.points),
      );
    assert.equal(r.route.flipped + r.route.flat, 0, c.id);
  }
});
