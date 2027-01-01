// Replay the host service-lines.ts candidate grid before its building,
// neighbour, cable and visibility filters. These are possible obstructions,
// not the number of rendered or real-world poles. No actor meshes involved.
import assert from "node:assert/strict";
import { BRIDGE } from "../../drive/street-profile.ts";
import { plan, coord, controlRoutes, extraControls } from "./courses.mjs";
import { lightRoutes } from "./light-routes.mjs";
import { supportRoutes } from "./support-routes.mjs";
import { inspectCourse } from "./geometry.mjs";

function inspect({ at, g, length }, lo, hi) {
  const { roadWidth, offsetM } = g.attributes,
    n = roadWidth.count / 2 - 1;
  const { deck, look, under, tags, nearLane } = g.userData;
  const posts = [];
  for (let m = Math.ceil(lo / 32) * 32; m < hi && m <= length; m += 32) {
    const t = m / length,
      k = Math.round(n * t),
      w = roadWidth.getX(k * 2);
    if (w < 4.5 || w > 7 || under[k] || tags[k] & BRIDGE) continue;
    const d = at(t + 1 / length)
        .sub(at(t - 1 / length))
        .normalize(),
      p = at(t),
      off = w / 2 + 1.21;
    const x = p.x * 69 - d.z * off,
      z = p.z * 69 + d.x * off;
    posts.push({
      m,
      x,
      z,
      y: deck(t) * 69,
      taken: nearLane(x / 69, z / 69, 0.4),
      control: nearLane((x + 0.001) / 69, z / 69, 0.4),
      base: Infinity,
      lane: Infinity,
    });
  }
  if (!posts.length) return posts;
  // Search on both sides of the pole station and around nearby returns.
  // Resample at 5 cm, independent of the half-metre reservation grid.
  function sample(m) {
    const t = m / length,
      p = at(t),
      k = t * n,
      u = k % 1;
    const h =
      offsetM.getX(2 * Math.floor(k)) * (1 - u) +
      offsetM.getX(2 * Math.ceil(k)) * u;
    const d = at(t + look)
      .sub(at(t - 0.55 * look))
      .normalize();
    const a = at(Math.min(1, t + 1.56 / length))
      .sub(at(Math.max(0, t - 1.56 / length)))
      .setY(0)
      .normalize();
    if (a.lengthSq() < 0.1) a.copy(d);
    const y = deck(t) * 69;
    for (const q of posts) {
      if (y + 1.81 < q.y - 0.29 || y > q.y + 9.91) continue;
      const x = q.x - p.x * 69,
        z = q.z - p.z * 69;
      q.base = Math.min(q.base, Math.hypot(x - h * d.z, z + h * d.x));
      q.lane = Math.min(q.lane, Math.hypot(x - h * a.z, z + h * a.x));
    }
  }
  const end = Math.min(length, hi + 120);
  for (let j = Math.max(0, lo - 120) * 20; j < end * 20; j++) sample(j / 20);
  sample(end);
  return posts.map(({ m, base, lane, taken, control }) => ({
    m,
    base: +base.toFixed(5),
    lane: +lane.toFixed(5),
    taken,
    control,
  }));
}

const list = process.env.COURSES?.split(",");
const routes = controlRoutes()
  .concat(
    supportRoutes().filter((c) => c.mode === "walk"),
    extraControls(),
    lightRoutes(plan, coord),
  )
  .filter((c) => !list || list.includes(c.id));
assert.ok(routes.length);
for (const c of routes) {
  assert.ok(!c.holdout && c.mode === "walk");
  await inspectCourse({ ...c, metres: 0 }, async (ctx) => {
    const posts = [];
    for (let lo = 0; lo <= ctx.length; lo += 192) {
      const hi = lo + 192;
      await ctx.update((lo + Math.min(hi, ctx.length)) / 2 / ctx.length);
      posts.push(...inspect(ctx, lo, hi));
    }
    const danger = posts.filter(
      (p) => !p.taken && Math.min(p.base, p.lane) < 0.46,
    );
    console.log(JSON.stringify({ id: c.id, posts, danger }));
    if (danger.length) process.exitCode = 1;
  });
}
