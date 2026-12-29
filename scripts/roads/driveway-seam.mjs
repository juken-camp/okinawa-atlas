// Scan the soil on each side of the two ramps of a mapped driveway.
// Project into the actual local draw coordinates. Keep discontinuities at
// a cut edge or kerb separate from a step between adjoining soil faces.
import { pathToFileURL } from "node:url";
import { fittedTerrain, inspectCourse, terrain } from "./geometry.mjs";
import { shoreRoutes } from "./shore-routes.mjs";
import { roadSection } from "./median-contact.mjs";
const mm = (x) => (Number.isFinite(x) ? +x.toFixed(4) : null);
export async function entryGround(
  m,
  pitch = 0.125,
  shared = process.env.EARTHWORK === "1",
) {
  const c = shoreRoutes().find((c) => c.id === "shore-uruma-walk");
  return inspectCourse(
    { ...c, metres: m },
    async (ctx) => {
      await ctx.update(m / ctx.length);
      const { p, arms, side, under, land } = roadSection(ctx, m);
      const { uv } =
        ctx.scene.getObjectByName("road-details").geometry.attributes;
      const soil = (a, b, c) =>
        [a, b, c].every((j) => Math.abs(uv.getY(j) - 0.5) < 0.0001);
      const walks = (a, b, c) =>
        Math.min(uv.getY(a), uv.getY(b), uv.getY(c)) > 7.99;
      const banks = [...new Set(arms.map((a) => a.fill?.bank))];
      const entries = banks.flatMap((b) => b?.entries ?? []);
      const d = ([x, z]) => Math.hypot(x / 128 - p.x, z / 128 - p.z) * 69;
      const path = entries.sort((a, b) => d(a[1]) - d(b[1]))[0];
      if (!path || d(path[1]) > 32) throw Error("No nearby entry");
      const [cx, cz] = path[1];
      const reports = [];
      for (const n of [0, 2]) {
        const [x, z] = path[n],
          length = Math.hypot(cx - x, cz - z);
        const dx = (cx - x) / length,
          dz = (cz - z) / length;
        const baseX = (x / 128 - p.x) * 69,
          baseZ = (z / 128 - p.z) * 69;
        const spans = [],
          notes = [];
        let buried = 0,
          road = 0,
          walk = 0,
          over = 0;
        for (let k = -40; k <= 40; k++) {
          const h = k * 0.1;
          let previous;
          for (let i = -40; i <= 50; i++) {
            const s = (i + 0.5) * 0.05;
            const X = baseX + s * dx + h * dz,
              Z = baseZ + s * dz - h * dx;
            const on = side(X, Z),
              way = under(X, Z, walks);
            const surface = under(X, Z, soil);
            const top = Math.max(under(X, Z) ?? -Infinity, land(X, Z));
            if (on !== undefined) {
              road++;
              if (top > on + 0.01) buried++;
            }
            if (way !== undefined) {
              walk++;
              if (surface > way + 0.002) over++;
            }
            const ground =
              surface !== undefined &&
              top <= surface + 0.0001 &&
              (on === undefined || on < top);
            if (ground && previous !== undefined) {
              spans.push({
                s: mm(s - 0.025),
                h: mm(h),
                delta: mm(Math.abs(top - previous)),
                from: mm(previous),
                to: mm(top),
              });
            }
            previous = ground ? top : undefined;
            if (Math.abs(h) > 1 && Math.abs(s) < 0.101 && k % 5 === 0)
              notes.push([mm(h), mm(s), mm(top), mm(on), mm(way), mm(surface)]);
          }
        }
        spans.sort((a, b) => b.delta - a.delta);
        const seam = spans.filter((r) => Math.abs(r.s) < 0.05);
        // A sloping driveway can fall below its neighbour. Test the
        // complete neighbourhood of each landing, including the strips
        // past the kerbs. Count only soil, excluding the slabs themselves.
        const around = {
          paved: 0,
          paths: 0,
          lift: 0,
          cover: 0,
          clear: Infinity,
          room: Infinity,
          worst: null,
        };
        const extent = Math.ceil(10 / pitch);
        for (let k = -extent; k < extent; k++)
          for (let j = -extent; j < extent; j++) {
            const X = baseX + (k + 0.33) * pitch,
              Z = baseZ + (j + 0.57) * pitch;
            const top = under(X, Z, soil);
            if (!Number.isFinite(top)) continue;
            const asphalt = side(X, Z),
              slabs = under(X, Z, walks);
            if (Number.isFinite(asphalt)) {
              around.paved++;
              if (top > asphalt - 0.005) around.lift++;
              if (asphalt - top < around.clear) {
                around.clear = asphalt - top;
                around.worst = [
                  mm(X - baseX),
                  mm(Z - baseZ),
                  mm(asphalt),
                  mm(top),
                ];
              }
            }
            if (Number.isFinite(slabs)) {
              around.paths++;
              if (top > slabs - 0.005) around.cover++;
              around.room = Math.min(around.room, slabs - top);
            }
          }
        around.clear = mm(around.clear);
        around.room = mm(around.room);
        reports.push({
          around,
          m,
          n,
          count: spans.length,
          step: spans.filter((r) => r.delta > 0.08).length,
          seam: seam.filter((r) => r.delta > 0.08).length,
          peak: spans[0],
          edge: seam[0],
          buried,
          road,
          over,
          walk,
          ...(process.env.DETAIL ? { notes, worst: spans.slice(0, 12) } : {}),
        });
      }
      return reports;
    },
    {
      trackArms: true,
      height: shared ? fittedTerrain(c.area) : terrain(c.area),
    },
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const m of [850, 974]) {
    for (const item of await entryGround(m, Number(process.env.PITCH ?? 0.125)))
      console.log(JSON.stringify(item));
  }
