// Numerical checks on the actual offset field. The second finite difference
// quantifies a kink, not passenger acceleration or the route's curvature.
import { pathToFileURL } from "node:url";
import { selected } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";
import { interpolation } from "./interpolation.mjs";
export function steering(g, length, metres) {
  const { offsetM: o, uv } = g.attributes;
  let dx = 0,
    d2 = 0,
    p = 0,
    d = 0,
    gaps = 0;
  const first = Math.max(
    0,
    Math.floor(((metres - 90) / length) * (o.count / 2 - 1)),
  );
  const last = Math.min(
    o.count / 2 - 1,
    Math.ceil(((metres + 90) / length) * (o.count / 2 - 1)),
  );
  for (let i = first; i <= last; i++) {
    const v = o.getX(2 * i),
      step = uv.getY(2 * i) - uv.getY(2 * i - 2);
    const next = (v - p) / step;
    if (i >= first + 1) dx = Math.max(dx, Math.abs(next));
    if (i >= first + 2) d2 = Math.max(d2, Math.abs(next - d) / step);
    if (i >= first + 1 && Math.abs(v - p) > 0.4) gaps++;
    p = v;
    d = next;
  }
  const errors = interpolation(g, true, first, last).map((r) => r[3]);
  const worst = Math.max(0, ...errors);
  return { dx, d2, gaps, worst, errors };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const sum = [];
  for (const c of selected()) {
    const { errors, ...r } = await inspectCourse(c, ({ g, length, t }) =>
      steering(g, length, t * length),
    );
    console.log(c.id, ...Object.values(r).map((v) => v.toFixed(5)));
    sum.push(...errors);
  }
  sum.sort((a, b) => a - b);
  console.log(
    "interpolation",
    sum.length,
    ...[0.5, 0.95, 0.99, 1].map((q) => sum[Math.ceil(q * sum.length) - 1]),
    "over 2cm",
    sum.filter((v) => v > 0.02).length,
  );
}
