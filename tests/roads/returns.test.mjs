import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { surfaceAt } from "../../scripts/roads/contact.mjs";
import { overlaps } from "../../scripts/roads/overlap.mjs";
import { gradeRoutes } from "../../scripts/roads/grade-routes.mjs";
import { throughRoutes } from "../../scripts/roads/tunnel-routes.mjs";

for (const c of gradeRoutes().filter(
  (c) => c.id.startsWith("deck-kochi-base-") && !c.reverse,
)) {
  test(c.id + " 先頭の斜めの断面の外にも舗装が続く", async () => {
    const r = await inspectCourse({ ...c, metres: 0 }, (s) => overlaps(s, 5));
    assert.equal(r.carried, r.missing);
    assert.ok(r.edgeGap < 0.035);
  });
}
for (const c of gradeRoutes().filter((c) =>
  c.id.startsWith("deck-bend-via-walk"),
)) {
  test(c.id + " 合流先に沿う歩道の内側を盛土が切り込まない", async () => {
    await inspectCourse(c, ({ g, length }) => {
      const { position: p, roadWidth: w, vergeM: lip } = g.attributes;
      const n = p.count / 2 - 1;
      let count = 0;
      // Compare both directions against the same physical edge at the
      // acute return, not the player offset. Keep the far anchor fixed.
      for (let k = 1; k <= n; k++) {
        const m = (k * length) / n,
          j = (c.reverse ? n - k : k) * 2;
        if (m < 216 || m > 224) continue;
        const r = (i) => (c.reverse ? lip.getX(i) : lip.getY(i));
        const h =
          Math.hypot(p.getX(j + 1) - p.getX(j), p.getZ(j + 1) - p.getZ(j)) *
          34.5;
        const extent = w.getX(j) * 0.5 + r(j);
        if (m < 220.1) {
          count++;
          assert.ok(extent >= 5.46, m + " m, " + extent);
        }
        if (m >= 222.7) assert.ok(extent < 4.0, "outgoing road widened");
        assert.ok(extent <= h);
        assert.ok(
          Math.abs(r(j) - r(j + (c.reverse ? 2 : -2))) < (length / n) * 0.84,
        );
      }
      assert.equal(count, 3);
    });
  });
}

test("国頭村の左側の広い歩道全幅を、上りの脇道が貫通しない", async () => {
  const c = throughRoutes().find((c) => c.id === "coast-walk-rev");
  await inspectCourse({ ...c, metres: 10051 }, ({ scene, g, length, at }) => {
    const b = scene.children.find(
        (m) => m.geometry?.attributes.carriage,
      ).geometry,
      p0 = at(10067 / length);
    const h = surfaceAt(g, p0.x, p0.z),
      q = surfaceAt(b, p0.x, p0.z);
    let n = 0,
      high = 0,
      low = 0;
    for (let m = 10056; m <= 10078; m += 0.25) {
      const p = at(m / length),
        d = at((m + 1) / length)
          .sub(p)
          .normalize();
      for (let w = 3.5; w <= 6.75; w += 0.25) {
        const x = (p.x - p0.x) * 69 + d.z * w,
          z = (p.z - p0.z) * 69 - d.x * w;
        const s = q(x, z),
          r = h(x, z);
        if (s == null || r == null) continue;
        n++;
        if (s > r + 0.02) high++;
        if (s < r - 0.12) low++;
      }
    }
    assert.ok(n > 400);
    assert.equal(high, 0);
    assert.equal(low, 0);
    assert.ok(b.userData.extraTriangles < 180);
  });
});
