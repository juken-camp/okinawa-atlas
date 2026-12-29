// Evaluate the service road crossing twice. First with the walking
// graph active. Then ray-cast at those same map points from the other
// bank with neither the walking ribbon nor its foundation visible.
import { pathToFileURL } from "node:url";
import { accessRoutes, exitRoutes, shoreRoutes } from "./shore-routes.mjs";
import { plan, pathAt } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";
import { roadSection } from "./median-contact.mjs";
const mm = (x) => +x.toFixed(4);
export async function approaches(c, angle) {
  const east = c.id.startsWith("bank-east-walk");
  angle ??= east ? 974 : 850;
  const rev = c.id.endsWith("-rev");
  const visit = await inspectCourse(c, async (ctx) => {
    const { g, length } = ctx,
      n = g.attributes.position.count / 2 - 1;
    const passes = [];
    for (const t of [0.5, 1, 0, 0.5]) {
      await ctx.update(t);
      const arr = Array.from(
        { length: n + 1 },
        (_, i) => g.attributes.position.getY(2 * i) * 69,
      );
      if (rev) arr.reverse();
      passes.push(arr);
    }
    const h = passes.at(-1);
    const again = Math.max(...h.map((q, i) => Math.abs(q - passes[0][i])));
    const s = h.slice(1).map((q, i) => (((q - h[i]) * n) / length) * 100);
    return {
      id: c.id,
      length: mm(length),
      min: mm(Math.min(...h)),
      max: mm(Math.max(...h)),
      slope: mm(Math.max(...s.map(Math.abs))),
      again: mm(again),
      heights: h,
    };
  });
  const { route } = plan(east ? exitRoutes()[0] : accessRoutes()[0]),
    { at } = pathAt(route);
  const q = shoreRoutes().find((q) => q.id === "shore-uruma-walk");
  const rays = await inspectCourse(
    { ...q, metres: angle },
    async (ctx) => {
      await ctx.update(angle / ctx.length);
      const { p, under, side, surface } = roadSection(ctx, angle);
      const { uv } =
        ctx.scene.getObjectByName("road-details").geometry.attributes;
      const walking = (a, b, c) =>
        Math.min(uv.getY(a), uv.getY(b), uv.getY(c)) >= 7.99;
      const pts = [];
      for (let m = 0.125; m < route.length; m += 0.25) {
        const a = at(m / route.length),
          dir = at((m + 0.08) / route.length)
            .sub(at((m - 0.08) / route.length))
            .normalize();
        const x = (a.x - p.x) * 69,
          z = (a.z - p.z) * 69;
        if (Math.hypot(x, z) > 52) continue;
        for (const d of [-0.65, 0, 0.65]) {
          const X = x + d * dir.z,
            Z = z - d * dir.x;
          const y = surface(X, Z);
          const asphalt = side(X, Z);
          const slabs = under(X, Z, walking);
          pts.push({
            m,
            d,
            x: mm(X),
            z: mm(Z),
            y: mm(y),
            slab: slabs == null ? null : mm(slabs),
            paved: asphalt == null ? null : mm(asphalt),
            void: y - Math.max(slabs ?? -Infinity, asphalt ?? -Infinity) > 0.01,
            cover: asphalt != null && slabs != null && slabs - asphalt > 0.01,
          });
        }
      }
      const missing = pts.filter((r) => r.void);
      let jump = 0;
      for (let i = 3; i < pts.length; i++)
        jump = Math.max(jump, Math.abs(pts[i].y - pts[i - 3].y));
      return {
        n: pts.length,
        open: missing.length,
        cover: pts.filter((r) => r.cover).length,
        jump: mm(jump),
        start: missing[0]?.m,
        end: missing.at(-1)?.m,
        pts,
      };
    },
    { trackArms: true },
  );
  return { ...visit, ...rays };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const c of process.env.EAST ? exitRoutes() : accessRoutes()) {
    const { heights, pts, ...r } = await approaches(c);
    console.log(
      JSON.stringify({ ...r, ...(process.env.DETAIL ? { heights, pts } : {}) }),
    );
  }
