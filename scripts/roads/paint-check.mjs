// Inspect stripe frames rather than inferring paint from the guide colour.
// Use the same supported controls for both bases. These angles measure an
// internal distortion of a marking, not an error against a surveyed heading.
import { inspectCourse } from "./geometry.mjs";
import { selected } from "./courses.mjs";
const f = (n) => +n.toFixed(3);
function spread(a) {
  let worst = 0;
  for (const x of a)
    for (const y of a)
      worst = Math.max(
        worst,
        Math.asin(Math.min(1, Math.abs(Math.sin(x - y)))),
      );
  return f((worst * 180) / Math.PI);
}
for (const course of selected()) {
  const c = process.env.STATION
    ? { ...course, metres: +process.env.STATION }
    : course;
  await inspectCourse(c, ({ g, t, length }) => {
    const { uv, crossAxis, crossPaint, crossingM, markM } = g.attributes;
    const map = new Map();
    for (let i = 0; i < uv.count; i += 2) {
      const s = uv.getY(i),
        delta = crossingM.getX(i);
      if (
        Math.abs(s - t * length) > 95 ||
        Math.abs(delta) > 3.2 ||
        markM.getZ(i) % 4 < 2
      )
        continue;
      const id = Math.round((s - delta) * 100);
      let group = map.get(id);
      if (!group) map.set(id, (group = { old: [], fixed: [] }));
      group.old.push(Math.atan2(crossAxis.getX(i), -crossAxis.getY(i)));
      group.fixed.push(Math.atan2(crossPaint.getW(i), crossPaint.getZ(i)));
    }
    for (const [id, { old, fixed }] of map)
      console.log(
        JSON.stringify({
          course: c.id,
          m: id / 100,
          stations: old.length,
          routeDeg: spread(old),
          roadDeg: spread(fixed),
          maxDeltaDeg: f(
            (Math.max(
              ...old.map((x, i) => Math.asin(Math.abs(Math.sin(x - fixed[i])))),
            ) *
              180) /
              Math.PI,
          ),
        }),
      );
  });
}
