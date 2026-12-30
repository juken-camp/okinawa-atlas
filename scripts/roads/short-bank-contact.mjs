// Dense check for a short valley on fitted terrain. Include all
// three hill-seat samples, the outer shoulders and seven additional
// cross sections between each pair of consecutive stations.
import assert from "node:assert/strict";
import { inspectCourse, terrain } from "./geometry.mjs";
import { localSurfaces } from "./branch-contact.mjs";
import { shoreRoutes } from "./shore-routes.mjs";

function inspectBank(ctx, m) {
  const { p, ground, route, visible, details, base } = localSurfaces(
    ctx,
    m,
    126,
  );
  const body = ctx.scene.getObjectByName("road-details");
  const pos = body.geometry.attributes.position;
  const { position: a, roadWidth } = ctx.g.attributes;
  const sample = (i) => [
    69 * ((a.getX(i) + a.getX(i + 1)) / 2 - p.x),
    69 * ((a.getZ(i) + a.getZ(i + 1)) / 2 - p.z),
    a.getX(i) - a.getX(i + 1),
    a.getZ(i) - a.getZ(i + 1),
    roadWidth.getX(i),
  ];
  const result = {
    checked: 0,
    original: 0,
    deep: 0,
    open: 0,
    high: 0,
    maxGap: 0,
    maxFoot: 0,
  };
  for (let k = 0; k + 2 < a.count; k += 2) {
    const station = (ctx.length * k) / (a.count - 2);
    if (Math.abs(station - m) > 82) continue;
    const start = sample(k),
      end = sample(k + 2);
    for (let j = 0; j < 8; j++) {
      const [x, z, dx, dz, width] = start.map(
        (s, i) => s + ((end[i] - s) * j) / 8,
      );
      for (const f of [
        -0.44, -0.35, -0.25, -0.125, 0, 0.125, 0.25, 0.35, 0.44,
      ]) {
        const d = (f * width) / Math.hypot(dx, dz);
        const u = x + d * dx,
          v = z + d * dz;
        const y = route(u, v, visible);
        if (y == null) continue;
        const soil = ground(u, v);
        if (y - soil < 0.65) continue;
        result.checked++;
        if (y - soil >= 4) {
          result.deep++;
          if (!j && (!f || Math.abs(f) === 0.35)) result.original++;
        }
        const gap = base(u, v, y, soil);
        let low = Infinity;
        details(u, v, (i, j, k, a, b, c) => {
          const h =
            69 *
            (body.position.y +
              body.scale.y *
                (pos.getY(i) * a + pos.getY(j) * b + pos.getY(k) * c));
          if (h < y + 0.004) low = Math.min(low, h);
          return false;
        });
        if (gap > 0.19) result.open++;
        if (low - soil > 0.25) result.high++;
        result.maxGap = Math.max(result.maxGap, gap);
        result.maxFoot = Math.max(result.maxFoot, low - soil);
      }
    }
  }
  return result;
}

const course = shoreRoutes().find((c) => c.id === "shore-tokashiki-walk");
const shared = process.env.SHARED_HEIGHT !== "0";
for (const reverse of [false, true]) {
  const c = reverse ? { ...course, from: course.to, to: course.from } : course;
  await inspectCourse(
    c,
    async (ctx) => {
      const m = reverse ? ctx.length - 1205 : 1205;
      let before;
      for (const d of [-100, 0, 100, 0]) {
        await ctx.update((m + d) / ctx.length);
        if (d) continue;
        const result = inspectBank(ctx, m);
        console.log(
          JSON.stringify({ id: c.id, shared, reverse, m, ...result }),
        );
        assert.ok(result.deep >= 140);
        assert.equal(result.open, 0);
        assert.equal(result.high, 0);
        if (before) assert.deepEqual(result, before);
        before = result;
      }
    },
    shared ? { sharedHeight: true } : { height: terrain(c.area) },
  );
}
