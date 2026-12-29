// Rolling samples of the visible side roads. Sum projected areas, not just
// the number of triangles, since adaptive tessellation changes the count.
import { pathToFileURL } from "node:url";
import { selected } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";
import { outsideGrades } from "./end-slopes.mjs";
export async function bankGrades(c, first = 0, last = Infinity) {
  return inspectCourse({ ...c, metres: first }, async (ctx) => {
    const length = ctx.length;
    const result = {
      id: c.id,
      windows: 0,
      n: 0,
      area: 0,
      over: 0,
      bad: 0,
      cliffs: 0,
      peak: 0,
      station: null,
      worst: [],
      hot: [],
    };
    for (let m = Math.max(1, first); m < Math.min(length, last); m += 85) {
      const t = m / length;
      await ctx.update(t);
      const r = outsideGrades(ctx, t, true, Math.min(85, length - m));
      result.windows++;
      for (const k of ["n", "area", "over", "bad", "cliffs"]) result[k] += r[k];
      if (r.peak > result.peak) {
        result.station = m;
        result.peak = r.peak;
        result.worst = r.failures.slice(0, 3);
      }
      if (r.bad > 0) result.hot.push([m, r.over, r.cliffs, r.bad, r.peak]);
    }
    return result;
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of selected())
    console.log(
      JSON.stringify(
        await bankGrades(
          c,
          +(process.env.FIRST ?? 0),
          +(process.env.LAST ?? Infinity),
        ),
      ),
    );
}
