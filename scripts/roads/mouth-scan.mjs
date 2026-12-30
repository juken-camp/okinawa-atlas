// Compare the active road with the side arm on the hill at Takuji.
// These samples refer to the real buffers, in metres. Area is a sum
// of small cells in the route frame, not surveyed ground area.
import { BufferGeometry } from "three";
import assert from "node:assert/strict";
import { approachRoutes, reverseApproaches } from "./approach-routes.mjs";
import { inspectCourse } from "./geometry.mjs";
import { localSurfaces } from "./branch-contact.mjs";
import { surfaceAt } from "./contact.mjs";

function scan(ctx, m, target, sign) {
  const { at, length } = ctx;
  const { p, route, visible, batch, branches, base, ground } = localSurfaces(
    ctx,
    m,
    116,
  );
  const tip = at(target / length);
  const arms = batch.userData.arms.filter(
    ({ e }) =>
      e.width <= 3.5 &&
      [e.a, e.b].some((n) => 69 * Math.hypot(tip.x - n.x, tip.z - n.z) < 2),
  );
  assert.equal(arms.length, 1);
  const { first, last } = arms[0];
  const pos = batch.attributes.position;
  const side = new BufferGeometry()
    .setAttribute("position", pos)
    .setIndex(Array.from(batch.index.array.slice(first, last)));
  const surface = surfaceAt(side, p.x, p.z, 0, 0, 120);
  const grades = [];
  for (let j = 0; j < side.index.count; j += 3) {
    const i = side.index.getX(j);
    const diff = (axis, k) => pos[axis](side.index.getX(j + k)) - pos[axis](i);
    const dx = diff("getX", 1),
      dz = diff("getZ", 1),
      u = diff("getX", 2),
      v = diff("getZ", 2),
      a = diff("getY", 1),
      b = diff("getY", 2);
    grades.push(
      Math.hypot(a * v - b * dz, dx * b - u * a) / Math.abs(dx * v - u * dz),
    );
  }
  const heights = [],
    axis = [];
  let opening = 0;
  for (let k = -75; k <= 75; k++) {
    const t = (target + k * 0.1) / length;
    const v = at(t + 0.18 / length)
        .sub(at(t - 0.18 / length))
        .normalize(),
      s = at(t);
    for (let j = 0; j <= 110; j++) {
      const q = j * 0.04 * sign;
      const x = (s.x - p.x) * 69 + v.z * q,
        z = (s.z - p.z) * 69 - v.x * q;
      const h = route(x, z, visible);
      if (h == null || surface(x, z) == null) continue;
      const b = branches(x, z);
      assert.ok(Number.isFinite(b));
      heights.push(b - h);
      if (j <= 20) axis.push(b - h);
      opening = Math.max(opening, base(x, z, h, ground(x, z)));
    }
  }
  side.dispose();
  assert.ok(axis.length > 0 && heights.length > 0);
  const mm = (y) => Math.round(y * 10000) / 10;
  const above = heights.filter((d) => d > 0.02).length;
  return {
    m,
    target,
    n: heights.length,
    above,
    areaM2: above * 0.004,
    highMM: mm(Math.max(...heights)),
    lowMM: mm(Math.min(...heights)),
    axisHighMM: mm(Math.max(...axis)),
    gapMM: mm(opening),
    maxPercent: +(100 * Math.max(...grades)).toFixed(2),
    over18: grades.filter((d) => d > 0.18).length,
  };
}
for (const [courses, m, target, sign] of [
  [approachRoutes(), 1250, 1298, -1],
  [reverseApproaches(), 250, 296.7, 1],
]) {
  const c = courses.find((r) => r.id.startsWith("approach-takuji"));
  const report = await inspectCourse(
    c,
    async (ctx) => {
      await ctx.update(m / ctx.length);
      return scan(ctx, m, target, sign);
    },
    { trackArms: true },
  );
  console.log(JSON.stringify({ id: c.id, ...report }));
}
