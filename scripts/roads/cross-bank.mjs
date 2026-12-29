// Compare an independent trace along the opposite carriageway to the
// actual background triangles. Project the route normal, not a fixed
// screen-space offset. Gaps in the mesh stay in the denominator.
import { pathToFileURL } from "node:url";
import { plan, pathAt } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";
import { causewayRoutes } from "./bridge-routes.mjs";
import { surfaceAt } from "./contact.mjs";
const round = (v) => +v.toFixed(4);
export async function bankReport(c) {
  const opposite = causewayRoutes().find(
    (v) => v.mode === c.mode && v.reverse !== c.reverse,
  );
  const { route } = plan(opposite);
  const { at: other } = pathAt(route);
  return inspectCourse(c, async ({ g, scene, at, update, length }) => {
    let surveyed = 0,
      missing = 0,
      count = 0,
      peakGrade = 0,
      low = Infinity,
      high = -Infinity,
      over = 0,
      tilted = 0;
    const errors = [],
      bad = [];
    const mesh = scene.children.find((o) => o.geometry?.attributes?.carriage);
    let focus, ground;
    const deck = (m) => g.userData.deck(m / length) * 69;
    for (let m = 12; m + 12 < length; m++) {
      const p = at(m / length),
        q = at((m + 0.5) / length);
      const dx = q.x - p.x,
        dz = q.z - p.z,
        dist = Math.hypot(dx, dz),
        nx = -dz / dist,
        nz = dx / dist;
      let t = 1 - m / length;
      for (let k = 0; k < 4; k++) {
        const s = other(t);
        t = Math.max(
          0,
          Math.min(
            1,
            t +
              (((s.x - p.x) * dx + (s.z - p.z) * dz) * 69) /
                dist /
                route.length,
          ),
        );
      }
      const s = other(t);
      const lateral = ((s.x - p.x) * nx + (s.z - p.z) * nz) * 69;
      const skew = Math.abs((s.x - p.x) * nz - (s.z - p.z) * nx) * 69;
      if (lateral < 7.8 || lateral > 14 || skew > 0.15) continue;
      if (!focus || m - focus.m > 46) {
        const mark = m + 46;
        const r = at(Math.min(mark / length, 1));
        focus = { m: mark, x: r.x, z: r.z };
        await update(Math.min(mark / length, 1));
        ground = surfaceAt(mesh.geometry, r.x, r.z, 0, 0, 75);
      }
      const y = deck(m);
      low = Math.min(y, low);
      high = Math.max(y, high);
      peakGrade = Math.max(peakGrade, Math.abs(deck(m + 0.5) - y) * 200);
      surveyed++;
      const hits = [];
      for (const off of [-2.6, 0, 2.6]) {
        count++;
        const u = ground(
          (s.x - focus.x) * 69 + nx * off,
          (s.z - focus.z) * 69 + nz * off,
        );
        if (u === undefined) {
          missing++;
          continue;
        }
        hits.push(u);
        const error = Math.abs(y - u);
        errors.push(error);
        if (error > 0.25) over++;
        if (error > 0.25 || process.env.DETAIL)
          bad.push([m, off, round(y), round(u), round(error)]);
      }
      if (hits.length === 3 && Math.abs(hits[0] - hits[2]) > 0.23) tilted++;
    }
    errors.sort((a, b) => a - b);
    bad.sort((a, b) => b[4] - a[4]);
    return {
      id: c.id,
      surveyed,
      count,
      low: round(low),
      high: round(high),
      peakGrade: round(peakGrade),
      missing,
      tilted,
      over,
      median: round(errors[Math.floor(errors.length / 2)]),
      p95: round(errors[Math.ceil(0.95 * errors.length) - 1]),
      max: round(errors.at(-1)),
      worst: process.env.DETAIL ? bad : bad.slice(0, 4),
    };
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const c of causewayRoutes())
    console.log(JSON.stringify(await bankReport(c)));
