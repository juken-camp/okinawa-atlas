// Across the *outside* of a bank walk, between the visible path and a
// second paved arm. Probe the triangle surfaces, not the productive
// contour builder. A path can be the active ribbon or a side feature.
import { pathToFileURL } from "node:url";
import { inspectCourse, fittedTerrain, terrain } from "./geometry.mjs";
import { accessRoutes } from "./shore-routes.mjs";
import { roadSection } from "./median-contact.mjs";
const mm = (v) => +v.toFixed(3);

export async function outerContact(
  c,
  step = 0.5,
  shared = process.env.EARTHWORK === "1",
) {
  return inspectCourse(
    c,
    async (ctx) => {
      const { at, length, g, update } = ctx;
      const sign = c.id.endsWith("-rev") ? -1 : 1;
      const pts = [];
      let cover = 0,
        buried = 0;
      const from = c.id.endsWith("-rev") ? length : 0;
      for (let station = 18; station < length + 18; station += 36) {
        const m = Math.min(length, station);
        await update(m / length);
        const { p, side, surface, under } = roadSection(ctx, m);
        for (let s = station - 18; s < station + 18 && s < length; s += step) {
          const t = s / length,
            pos = at(t),
            a = at(Math.min(1, t + 0.12 / length)),
            b = at(Math.max(0, t - 0.12 / length));
          const d = a.sub(b).normalize().multiplyScalar(sign);
          const x = (pos.x - p.x) * 69,
            z = (pos.z - p.z) * 69;
          const y = g.userData.deck(t) * 69;
          const road = (u) => side(x + d.z * u, z - d.x * u);
          if (road(1.25) != null) continue;
          let lip, outer;
          for (let j = 13; j <= 168; j++) {
            const edge = road(j / 10);
            if (edge == null) continue;
            lip = j / 10;
            outer = edge;
            break;
          }
          if (!lip || lip < 1.65 || Math.abs(y - outer) > 3.2) continue;
          for (let h = 0; h <= 5; h++) {
            const ySide = road(lip + h * 0.2);
            if (ySide == null) continue;
            const w = lip + h * 0.2;
            const q = under(x + d.z * w, z - d.x * w);
            cover++;
            if (q > ySide + 0.01) buried++;
          }
          for (let j = 0; j < 10; j++) {
            const u = (j + 0.5) / 10,
              w = 1.12 + u * (lip - 1.22);
            const top = surface(x + d.z * w, z - d.x * w);
            const delta = y + (outer - y) * u - top;
            pts.push({
              m: mm(Math.abs(from - s)),
              w: mm(w),
              lip: mm(lip),
              y: mm(y),
              outer: mm(outer),
              top: mm(top),
              delta: mm(delta),
            });
          }
        }
      }
      const low = pts.filter((p) => p.delta > 0.4);
      return {
        id: c.id,
        n: pts.length,
        low: low.length,
        small: pts.filter((q) => q.lip <= 6 && Math.abs(q.y - q.outer) <= 0.45)
          .length,
        peak: mm(Math.max(0, ...pts.map((p) => p.delta))),
        cover,
        buried,
        worst: pts.sort((a, b) => b.delta - a.delta).slice(0, 4),
        ...(process.env.DETAIL ? { pts } : {}),
      };
    },
    {
      trackArms: true,
      height: shared ? fittedTerrain(c.area) : terrain(c.area),
    },
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of accessRoutes())
    console.log(JSON.stringify(await outerContact(c)));
}
