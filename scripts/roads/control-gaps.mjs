// Reconstruct the support cylinders in scenery.ts from a real route after
// width, sidewalk and intersection resolution. World distance in app metres.
import { inspectCourse } from "./geometry.mjs";
import { controlRoutes, extraControls } from "./courses.mjs";
import { supportRoutes } from "./support-routes.mjs";
import { LIT, SIDEWALK } from "../../drive/street-profile.ts";

export function controlGaps({ g, at, length, roads }, lo = 0, hi = length) {
  const { offsetM, roadWidth } = g.attributes,
    n = offsetM.count / 2 - 1;
  const { look, tags, under } = g.userData;
  const hits = [];
  for (const [i, control] of roads.controls) {
    const m = 2 * i;
    if (
      m < lo ||
      m >= hi ||
      m >= length ||
      !(control === -1 || (control === -2 && !roads.mouths.has(i * 3 + 1)))
    )
      continue;
    const idx = Math.round((m / length) * n);
    const width = roadWidth.getX(idx * 2);
    if (
      under[idx] ||
      (width < 4.5 && (width < 2.6 || !(tags[idx] & (LIT | SIDEWALK))))
    )
      continue;
    const p = at(m / length),
      d = at((m + 2) / length).sub(p);
    if (d.lengthSq() < 1e-9) continue;
    d.normalize();
    const offset = width / 2 + (control === -1 ? 1.56 : 1.44);
    const x = p.x * 69 + d.z * offset,
      z = p.z * 69 - d.x * offset;
    let min = Infinity,
      current = Infinity,
      side,
      edge,
      atM,
      minEdge = Infinity,
      rate = 0,
      previous;
    for (let j = -160; j <= 160; j++) {
      const station = m + j / 20;
      if (station < 0 || station > length) continue;
      const t = station / length,
        k = t * n,
        a = Math.floor(k),
        b = Math.ceil(k),
        r = k - a;
      const read = (attr) => attr.getX(a * 2) * (1 - r) + attr.getX(b * 2) * r;
      const h = read(offsetM);
      const q = at(t),
        v = at(t + look)
          .sub(at(t - 0.55 * look))
          .normalize();
      const X = q.x * 69 + v.z * h,
        Z = q.z * 69 - v.x * h;
      const distance = Math.hypot(X - x, Z - z);
      // The host player (journey-camera.ts) offsets the observer on
      // a symmetric 1.56 m tangent instead of the base view tangent.
      const dir = at(t + 1.56 / length)
        .sub(at(t - 1.56 / length))
        .normalize();
      current = Math.min(
        current,
        Math.hypot(q.x * 69 + dir.z * h - x, q.z * 69 - dir.x * h - z),
      );
      const shoulder = Math.abs(h) - read(roadWidth) / 2;
      if (distance < min) {
        min = distance;
        side = h;
        edge = shoulder;
        atM = station;
      }
      minEdge = Math.min(minEdge, shoulder);
      if (previous != null) rate = Math.max(rate, Math.abs(h - previous) * 20);
      previous = h;
    }
    const r = (x) => +x.toFixed(4);
    hits.push({
      m,
      control,
      atM,
      width: r(width),
      x: r(x),
      z: r(z),
      nearest: r(min),
      current: r(current),
      offset: r(side),
      edge: r(edge),
      minEdge: r(minEdge),
      rate: r(rate),
    });
  }
  return hits;
}
if (import.meta.main) {
  let routes = process.argv.includes("--schools")
    ? extraControls()
    : controlRoutes().concat(supportRoutes().filter((c) => c.mode === "walk"));
  if (process.env.COURSES)
    routes = routes.filter((c) =>
      process.env.COURSES.split(",").includes(c.id),
    );
  if (!routes.length) throw Error("No walk");
  let failures = 0,
    count = 0;
  for (const c of routes) {
    await inspectCourse(c, async (ctx) => {
      let points = [];
      const stride = 300;
      for (let m = 0; m < ctx.length; m += stride) {
        await ctx.update(Math.min(ctx.length, m + stride / 2) / ctx.length);
        points.push(...controlGaps(ctx, m, m + stride));
      }
      console.log(JSON.stringify({ id: c.id, length: ctx.length, points }));
      count += points.length;
      failures += points.filter(
        (p) => Math.min(p.nearest, p.current) < 0.5,
      ).length;
    });
  }
  console.error({ routes: routes.length, count, failures });
  if (failures) process.exitCode = 1;
}
