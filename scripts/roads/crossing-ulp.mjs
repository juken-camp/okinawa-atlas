// Run from the project root with EARTHWORK=1 node scripts/roads/crossing-ulp.mjs.
// Report interpolation precision in millimetres, not a survey accuracy.
import assert from "node:assert/strict";
import { selected, plan } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";
const ids = "chatan,itoman,nago,naha,route58,kume,kurima,ishigaki,shuri";
process.env.COURSES ??= ids;
function quantum(x, z) {
  const span = Math.max(Math.abs(Math.fround(x)), Math.abs(Math.fround(z)));
  return span ? 69000 * 2 ** (Math.floor(Math.log2(span)) - 23) : 0;
}
const total = [];
for (const course of selected()) {
  assert.ok(!course.holdout);
  const { route } = plan(course);
  const rows = await inspectCourse(
    { ...course, metres: Math.min(199, route.length * 0.5) },
    async ({ scene, length, g, update }) => {
      const rows = [];
      const a = g.attributes,
        origin = g.userData.asphaltOrigin;
      for (let start = 0; start < length; start += 398) {
        const end = Math.min(start + 398, length + 0.01);
        await update((0.5 * (start + end)) / length);
        assert.ok(origin.equals(g.userData.asphaltOrigin));
        scene.traverse((o) => {
          const sheet = o.geometry;
          if (sheet?.attributes?.crossPaint && sheet.userData.asphaltOrigin)
            assert.ok(origin.equals(sheet.userData.asphaltOrigin));
        });
        for (let i = 0; i < a.uv.count; i += 2) {
          const m = a.uv.getY(i);
          if (m < start || m >= end || Math.abs(a.crossingM.getX(i)) >= 0.75)
            continue;
          if (a.markM.getZ(i) % 4 < 2) continue;
          const x = a.crossPaint.getX(i),
            z = a.crossPaint.getY(i);
          rows.push({
            m,
            x,
            z,
            old: quantum(x, z),
            local: quantum(x - origin.x, z - origin.y),
          });
        }
      }
      return rows;
    },
  );
  total.push(...rows);
  show(course.id, rows);
  if (process.env.DETAIL) console.log(JSON.stringify(rows));
}
show("total", total);
function show(id, rows) {
  const worst = (key) => +Math.max(0, ...rows.map((r) => r[key])).toFixed(4);
  console.log(
    JSON.stringify({
      id,
      samples: rows.length,
      crossings: new Set(rows.map((r) => r.x + "," + r.z)).size,
      oldMM: worst("old"),
      localMM: worst("local"),
      worse: rows.filter((r) => r.local > r.old).length,
    }),
  );
}
