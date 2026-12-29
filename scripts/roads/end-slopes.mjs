// The tangent check in road-ends.mjs deliberately stops at the first
// missing sample. Inspect actual road triangles on bends and side arms too.
import { pathToFileURL } from "node:url";
import { inspectCourse } from "./geometry.mjs";
import { selected } from "./courses.mjs";
const round = (x) => +x.toFixed(3);
export function outsideGrades(
  { at, length, scene, g },
  end,
  trace = false,
  max = 85,
) {
  const p = at(end),
    v = p
      .clone()
      .sub(at(end + ((end ? -1 : 1) * 4) / length))
      .normalize();
  const geom = scene.children.find(
    (m) => m.geometry?.attributes.carriage,
  )?.geometry;
  const { position: a } = geom.attributes;
  const rel = (i) => {
    const x = (a.getX(i) - p.x) * 69,
      z = (a.getZ(i) - p.z) * 69;
    return [v.x * x + v.z * z, v.z * x - v.x * z, a.getY(i) * 69];
  };
  const deck = g.userData.deck(end) * 69;
  let n = 0,
    over = 0,
    cliffs = 0,
    area = 0,
    bad = 0,
    peak = 0;
  const failures = [];
  for (let k = 0; k < geom.index.count; k += 3) {
    const i = geom.index.getX(k);
    if (Math.hypot(a.getX(i) - p.x, a.getZ(i) - p.z) * 69 > max + 25) continue;
    const xyz = [
      rel(i),
      rel(geom.index.getX(k + 1)),
      rel(geom.index.getX(k + 2)),
    ];
    const [[x, z, h], [b, c, y], [d, e, t]] = xyz;
    const m = (x + b + d) / 3,
      s = (z + c + e) / 3;
    if (m < 0 || m > max || Math.abs(s) > 27) continue;
    const det = (b - x) * (e - z) - (c - z) * (d - x);
    if (Math.abs(det) < 0.02) continue;
    const gx = ((y - h) * (e - z) - (t - h) * (c - z)) / det,
      gz = ((t - h) * (b - x) - (y - h) * (d - x)) / det;
    const grade = 100 * Math.hypot(gx, gz);
    n++;
    area += Math.abs(det) * 0.5;
    if (grade > 21) {
      over++;
      bad += Math.abs(det) * 0.5;
      if (grade > 30) cliffs++;
      if (trace)
        failures.push({
          k,
          grade: round(grade),
          m: round(m),
          side: round(s),
          xyz: xyz.map((r) => r.map(round)),
        });
    }
    peak = Math.max(peak, grade);
  }
  failures.sort((a, b) => b.grade - a.grade);
  return {
    end,
    deck: round(deck),
    n,
    area: round(area),
    over,
    cliffs,
    bad: round(bad),
    peak: round(peak),
    ...(trace ? { failures } : {}),
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of selected())
    await inspectCourse(c, async (ctx) => {
      for (const end of [0, 1]) {
        await ctx.update(end);
        console.log(
          JSON.stringify({
            id: c.id,
            ...outsideGrades(ctx, end, !!process.env.TRACE),
          }),
        );
      }
    });
}
