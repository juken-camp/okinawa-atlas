// Project the marked road axis through the actual walk mesh. The two
// approach slabs end part-way under the lane, so use the road itself
// for the surface label, not the edges of the walking graph.
import { pathToFileURL } from "node:url";
import { roadSection } from "./median-contact.mjs";
import { inspectCourse, ribbonFilter } from "./geometry.mjs";
import { accessRoutes, exitRoutes } from "./shore-routes.mjs";
const mm = (x) => (Number.isFinite(x) ? +x.toFixed(4) : null);
function range(rows, k) {
  const q = rows
    .map((r) => r[k])
    .filter(Number.isFinite)
    .map(Math.abs)
    .sort((a, b) => a - b);
  return [
    q.length,
    ...[0.5, 0.95, 1].map((f) => mm(q[Math.ceil(q.length * f) - 1])),
  ];
}
export async function crossingBed(c, detail = !!process.env.DETAIL) {
  return inspectCourse(
    c,
    async (ctx) => {
      const { g, length, scene } = ctx;
      const m = c.metres;
      await ctx.update(m / length);
      const { p, route, under, side } = roadSection(ctx, m);
      const { uv } = scene.getObjectByName("road-details").geometry.attributes;
      const {
        vergeM: q,
        markM,
        crossPaint: paint,
        uv: s,
        paving,
      } = g.attributes;
      const j = 2 * Math.round(((q.count / 2 - 1) * m) / length);
      const cx = (paint.getX(j) - p.x) * 69,
        cz = (paint.getY(j) - p.z) * 69;
      const u = paint.getZ(j),
        v = paint.getW(j),
        radius = Math.hypot(u, v);
      if (radius < 1 || markM.getZ(j) % 4 < 2) throw Error("No marked road");
      const rows = [];
      for (let k = -82; k < 82; k++)
        for (let h = -3; h <= 3; h++) {
          const d = (k + 0.5) * 0.1,
            w = h * 0.13;
          const X = cx + (d * v + w * u) / radius,
            Z = cz + (-d * u + w * v) / radius;
          let a, bed;
          const y = route(
            X,
            Z,
            ribbonFilter(g, (i, x, m, width, lip) => {
              const chain = q.getZ(i),
                rate = q.getW(i);
              const exact = width < 2.6 && chain !== 0;
              const crossing = paving.getW(i) === 4;
              a = {
                width: width + 2 * lip - 0.085,
                x,
                m,
                crossing,
                exact,
                painted:
                  markM.getZ(i) % 4 >= 2 &&
                  paint.getX(i) === paint.getX(j) &&
                  paint.getY(i) === paint.getY(j) &&
                  paint.getZ(i) === u &&
                  paint.getW(i) === v,
                u: exact ? Math.sign(chain) * x : null,
                v: exact ? Math.abs(chain) - 1 + (m - s.getY(i)) * rate : null,
              };
            }),
          );
          const road = side(X, Z);
          const top = under(X, Z, (a, b, c, u, v, w) => {
            if (Math.min(uv.getY(a), uv.getY(b), uv.getY(c)) < 15.5)
              return false;
            const axis = (f) => uv[f](a) * u + uv[f](b) * v + uv[f](c) * w;
            bed = [axis("getY") - 17, axis("getX")];
            return true;
          });
          const asphalt = Number.isFinite(road);
          const lower = asphalt ? road : top;
          if (!a) throw Error("Missing walkway " + [k, h]);
          rows.push({
            d: mm(d),
            w: mm(w),
            m: mm(a.m),
            asphalt,
            slab: !!bed,
            width: mm(a.width),
            crossing: a.crossing,
            painted: a.painted,
            exact: a.exact,
            gap: mm(y - lower),
            x: mm(X),
            z: mm(Z),
            y: mm(y),
            u: bed && a.exact ? mm(a.u - bed[0]) : null,
            v: bed && a.exact ? mm(a.v - bed[1]) : null,
          });
        }
      const approaches = rows.filter((r) => !r.asphalt && r.slab);
      const area = rows.filter((r) => r.asphalt);
      return {
        id: c.id,
        radius: mm(radius),
        cx: mm(cx),
        cz: mm(cz),
        n: rows.length,
        road: area.length,
        slabs: approaches.length,
        missing: rows.filter((r) => !r.asphalt && !r.slab).length,
        // Crossing style alone used to apply all the way to the
        // approach ends. A matched station lets the shader clip it.
        graphApproach: approaches.filter((r) => r.crossing).length,
        unbounded: approaches.filter(
          (r) =>
            r.crossing && (!r.exact || !r.painted || Math.abs(r.d) <= radius),
        ).length,
        registered: approaches.filter((r) => r.exact).length,
        axis: rows.filter((r) => r.painted).length,
        outside: rows.filter((r) => r.asphalt !== Math.abs(r.d) < radius)
          .length,
        masked: area.filter((r) => !r.crossing).length,
        margin: range(
          rows.map((r) => ({ error: r.width - 2 })),
          "error",
        ),
        u: range(approaches, "u"),
        v: range(approaches, "v"),
        gap: range(approaches, "gap"),
        sunk: rows.filter((r) => r.gap < 0.003).length,
        ...(detail ? { rows, origin: [p.x, p.z] } : {}),
      };
    },
    { trackArms: true },
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const c of [...exitRoutes(), ...accessRoutes()])
    console.log(JSON.stringify(await crossingBed(c)));
