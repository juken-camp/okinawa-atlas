// Vertical transects through both walking-route endpoints. Probe the
// actual meshes on either side of an endpoint using its outgoing tangent.
// Run in both graph directions. Only a mapped path in road-details is
// evidence of a continuing pavement. A road fill by itself is not.
import { pathToFileURL } from "node:url";
import { accessRoutes, shoreRoutes } from "./shore-routes.mjs";
import { plan } from "./courses.mjs";
import { inspectCourse, ribbonFilter } from "./geometry.mjs";
import { roadSection } from "./median-contact.mjs";

const mm = (x) => (Number.isFinite(x) ? +x.toFixed(4) : null);
export async function pavement(c, end, distance = 12) {
  const L = plan(c).route.length;
  const eye = end ? L - distance : distance;
  return inspectCourse(
    { ...c, metres: eye },
    async (ctx) => {
      await ctx.update(eye / L);
      const section = roadSection(ctx, end ? L : 0);
      if (!section) return;
      const { route, under, side, visible, p, land } = section;
      const { uv } =
        ctx.scene.getObjectByName("road-details").geometry.attributes;
      const a = ctx.at(end ? 1 - 1 / L : 1 / L);
      const mag = Math.hypot(a.x - p.x, a.z - p.z);
      const dx = (p.x - a.x) / mag,
        dz = (p.z - a.z) / mag;
      const report = { id: c.id, end, eye: mm(eye), length: mm(L), rows: [] };
      const walking = (a, b, c) =>
        Math.min(uv.getY(a), uv.getY(b), uv.getY(c)) >= 7.99;
      const sample = (d, h) => {
        const X = d * dx - h * dz,
          Z = d * dz + h * dx;
        const active = route(X, Z, visible);
        const walk = under(X, Z, walking);
        return { active, walk, X, Z };
      };
      const width = ({ lo, hi, n }) =>
        n ? [mm(lo - 0.01), mm(hi + 0.01), mm(n * 0.02)] : null;
      for (let j = -60; j <= 200; j++) {
        const d = j * 0.1;
        const { active, walk, X, Z } = sample(d, 0);
        const line = {
          d: mm(d),
          active: mm(active),
          walk: mm(walk),
          side: mm(side(X, Z)),
          land: mm(land(X, Z)),
        };
        const span = () => ({ lo: Infinity, hi: -Infinity, n: 0 });
        const top = span(),
          slab = span();
        for (let k = -75; k <= 75; k++) {
          const h = k * 0.02;
          const { active, walk } = sample(d, h);
          for (const [height, r] of [
            [active, top],
            [walk, slab],
          ])
            if (Number.isFinite(height)) {
              r.lo = Math.min(r.lo, h);
              r.hi = Math.max(r.hi, h);
              r.n++;
            }
        }
        report.rows.push({
          ...line,
          ribbon: width(top),
          continuation: width(slab),
        });
      }
      // Recover the texture coordinates at the same floor points on
      // the transparent walking ribbon and the opaque bed below it.
      // Compare in metres before repeating the tile. Include the bevel
      // separately when checking for a projecting foundation.
      let path, lower, size;
      const { vergeM, uv: strip, markM, paving, crossPaint } = ctx.g.attributes;
      let X = 0,
        Z = 0;
      const ribbon = ribbonFilter(ctx.g, (i, x, m, w, lip) => {
        const u = crossPaint.getZ(i),
          v = crossPaint.getW(i),
          r2 = u * u + v * v;
        const outside =
          markM.getZ(i) % 4 >= 2 &&
          r2 >= 1 &&
          Math.abs(
            (X - crossPaint.getX(i)) * v - (Z - crossPaint.getY(i)) * u,
          ) *
            69 >
            r2;
        const mapped =
          vergeM.itemSize === 4 &&
          vergeM.getZ(i) !== 0 &&
          (paving.getW(i) !== 4 || outside) &&
          w < 2.6;
        const code = vergeM.getZ(i);
        path = mapped
          ? [
              x * Math.sign(code),
              Math.abs(code) - 1 + (m - strip.getY(i)) * vergeM.getW(i),
            ]
          : null;
        size = w / 2 + lip - 0.0425;
      });
      const bed = (a, b, c, u, v, w) => {
        if (!walking(a, b, c)) return false;
        const vertex = (f) => uv[f](a) * u + uv[f](b) * v + uv[f](c) * w;
        lower =
          vertex("getY") > 15.5 ? [vertex("getY") - 17, vertex("getX")] : null;
        return true;
      };
      let samples = 0,
        covered = 0,
        ledge = 0,
        count = 0;
      const distance = [],
        lateral = [],
        drop = [],
        edge = [];
      for (let j = 0; j < 48; j++) {
        const d = -(j + 0.5) / 8;
        const x = d * dx,
          z = d * dz;
        const centre = route(x, z, ribbon);
        if (!Number.isFinite(centre)) continue;
        for (let n = -3; n <= 3; n++) {
          const h = n * 0.25;
          const u = x - h * dz,
            v = z + h * dx;
          path = lower = undefined;
          X = p.x + u / 69;
          Z = p.z + v / 69;
          const top = route(u, v, ribbon);
          const base = under(u, v, bed);
          if (!Number.isFinite(top) || !Number.isFinite(base)) continue;
          samples++;
          edge.push(Math.abs(size - 1));
          drop.push(top - base);
          if (!path || !lower) continue;
          covered++;
          lateral.push(Math.abs(path[0] - lower[0]));
          distance.push(Math.abs(path[1] - lower[1]));
        }
        for (const sign of [-1, 1])
          for (let k = 0; k < 15; k++) {
            const h = sign * (1.06 + k * 0.02);
            const support = under(
              x - h * dz,
              z + h * dx,
              (a, b, c) => !walking(a, b, c),
            );
            if (support > centre - 0.115) ledge++;
            count++;
          }
      }
      const stat = (data) => {
        data.sort((a, b) => a - b);
        return [
          data[0],
          data[Math.floor(data.length / 2)],
          data[Math.floor(0.95 * data.length)],
          data.at(-1),
        ].map(mm);
      };
      report.joint = {
        samples,
        covered,
        ledge,
        count,
        drop: stat(drop),
        edge: stat(edge),
        u: stat(lateral),
        v: stat(distance),
      };
      return report;
    },
    { trackArms: true },
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const courses = [
    ...accessRoutes(),
    ...shoreRoutes().filter((c) => c.id === "shore-uruma-walk"),
  ];
  for (const c of courses) {
    if (process.env.COURSES && !process.env.COURSES.split(",").includes(c.id))
      continue;
    for (const end of [true, false]) {
      const data = await pavement(c, end);
      if (data) console.log(JSON.stringify(data));
    }
  }
}
