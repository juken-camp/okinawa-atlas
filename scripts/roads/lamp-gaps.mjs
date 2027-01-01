// Evaluate the walking trajectory against mapped street lamps in
// public/wayside, using the same three-metre query as neighbourhood.ts.
// This reads no lamp data from the road implementation.
import { lightRoutes, mappedLamps } from "./light-routes.mjs";
import { plan, coord, controlRoutes, extraControls } from "./courses.mjs";
import { supportRoutes } from "./support-routes.mjs";
import { inspectCourse } from "./geometry.mjs";
const lamps = mappedLamps();
export function lampGaps({ g, at, length }, lo, hi) {
  const { roadWidth: w, offsetM: o } = g.attributes,
    n = o.count / 2 - 1,
    { look, deck } = g.userData;
  const track = [];
  const mid = (lo + hi) / 2,
    c = at(mid / length);
  for (
    let j = Math.max(0, Math.floor((mid - 210) / 3));
    j * 3 <= Math.min(length, mid + 210);
    j++
  ) {
    const m = j * 3,
      t = m / length,
      k = Math.round(n * t),
      p = at(t);
    track.push({
      m,
      x: p.x * 69,
      z: p.z * 69,
      w: w.getX(k * 2),
      y: deck(t) * 69,
    });
  }
  const hits = [];
  for (const { id, x, z } of lamps) {
    if (
      Math.abs(x - Math.round(c.x * 69)) > 160 ||
      Math.abs(z - Math.round(c.z * 69)) > 160
    )
      continue;
    let r = Infinity,
      a;
    for (const q of track) {
      const d = (x - q.x) ** 2 + (z - q.z) ** 2;
      if (d < r) {
        a = q;
        r = d;
      }
    }
    if (
      !a ||
      a.m < lo ||
      a.m >= hi ||
      r > 11 ** 2 ||
      Math.sqrt(r) < a.w * 0.5 + 0.4
    )
      continue;
    let nearest = Infinity,
      current = Infinity,
      rate = 0,
      previous,
      atM = 0,
      off = 0,
      ed = 0,
      dSide = 0,
      floor = 0;
    for (let j = -220; j <= 220; j++) {
      const m = a.m + j / 20;
      if (m < 0 || m > length) continue;
      const t = m / length,
        k = t * n,
        l = Math.floor(k),
        b = Math.ceil(k),
        f = k - l;
      const p = at(t),
        d = at(t + look)
          .sub(at(t - 0.55 * look))
          .normalize();
      const h = o.getX(l * 2) * (1 - f) + o.getX(b * 2) * f;
      const u = x - p.x * 69,
        v = z - p.z * 69;
      const delta = Math.hypot(u - h * d.z, v + h * d.x);
      const dir = at(t + 1.56 / length)
        .sub(at(t - 1.56 / length))
        .normalize();
      current = Math.min(current, Math.hypot(u - h * dir.z, v + h * dir.x));
      if (previous !== undefined)
        rate = Math.max(rate, Math.abs(h - previous) * 20);
      previous = h;
      if (delta >= nearest) continue;
      nearest = delta;
      atM = m;
      off = h;
      dSide = u * d.z - v * d.x;
      floor = deck(t) * 69;
      ed = Math.abs(h) - (w.getX(l * 2) * (1 - f) + w.getX(b * 2) * f) * 0.5;
    }
    const round = (x) => +x.toFixed(4);
    hits.push({
      id,
      x,
      z,
      m: a.m,
      w: round(a.w),
      atM,
      off: round(off),
      side: round(dSide),
      edge: round(ed),
      nearest: round(nearest),
      current: round(current),
      rate: round(rate),
      deck: round(floor),
    });
  }
  return hits;
}
if (import.meta.main) {
  let routes = process.argv.includes("--lit")
    ? lightRoutes(plan, coord)
    : process.argv.includes("--schools")
      ? extraControls()
      : controlRoutes().concat(
          supportRoutes().filter((c) => c.mode === "walk"),
        );
  if (process.env.COURSES)
    routes = routes.filter((c) =>
      process.env.COURSES.split(",").includes(c.id),
    );
  if (!routes.length) throw Error("No route");
  let count = 0,
    failures = 0;
  for (const c of routes)
    await inspectCourse(c, async (ctx) => {
      const points = [];
      for (let m = 0; m < ctx.length; m += 240) {
        const end = Math.min(ctx.length + 1, m + 240);
        await ctx.update((m + end) / 2 / ctx.length);
        points.push(...lampGaps(ctx, m, end));
      }
      count += points.length;
      failures += points.filter(
        (x) => Math.min(x.nearest, x.current) < 0.52,
      ).length;
      console.log(JSON.stringify({ id: c.id, length: ctx.length, points }));
    });
  console.error({ routes: routes.length, count, failures });
  if (failures) process.exitCode = 1;
}
