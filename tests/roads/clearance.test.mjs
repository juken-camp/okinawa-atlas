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

import { steering } from "../../scripts/roads/steering.mjs";

test("急な横寄せの変化を抑え、曲がり角で誘導の中心が三角形の補間に引っ張られない", async () => {
  const failed = [];
  for (const c of selected()) {
    const r = await inspectCourse(c, ({ g, length, t }) =>
      steering(g, length, t * length),
    );
    if (r.worst > 0.024 || r.gaps || r.d2 > 0.1)
      failed.push([c.id, r.worst, r.gaps, r.d2]);
  }
  assert.deepEqual(failed, []);
});

test("歩く向きが一定の道路で補間の副作用で車道中央へ引き込まない", async () => {
  const c = selected().find((c) => c.id === "yaeyama");
  if (!c) return;
  await inspectCourse(c, ({ g }) => {
    const { offsetM, roadWidth, uv } = g.attributes;
    for (let i = 0; i < offsetM.count; i += 2) {
      const m = uv.getY(i);
      if (m < 24 || m > 70) continue;
      const d = offsetM.getX(i) - roadWidth.getX(i) * 0.5;
      assert.ok(
        d > -0.6,
        "歩行位置が白線より内側 " + (-d).toFixed(2) + "m at " + m.toFixed(1),
      );
    }
  });
});
