// Repeated bores with short open sections in between. Same graphs as
// the player. Visit midpoints and neighbouring lanes tiles in both orders.
import { inspectCourse } from "./geometry.mjs";
import { throughRoutes } from "./tunnel-routes.mjs";
import { plan } from "./courses.mjs";
const round = (d) => Number(d.toFixed(3));
for (const c of throughRoutes()) {
  if (process.env.COURSES && !process.env.COURSES.split(",").includes(c.id))
    continue;
  const { route } = plan(c);
  const count = Math.ceil(route.length / 440);
  await inspectCourse(
    c,
    async ({ g, update, length }) => {
      const p = g.attributes.position,
        n = p.count / 2 - 1,
        step = length / n;
      const y = (i) => p.getY(2 * i) * 69;
      const seen = new Map();
      let shift = 0,
        passed = 0,
        reads = 0,
        drift = 0;
      for (let k = 0; k <= count * 2; k++) {
        const t = k <= count ? k / count : (2 * count - k) / count;
        const before = y(Math.round(n * t));
        await update(t);
        const current = y(Math.round(n * t));
        if (k <= count) drift = Math.max(drift, Math.abs(current - before));
        for (
          let i = Math.max(0, Math.floor((t * length - 130) / step));
          i <= Math.min(n, Math.ceil((t * length + 160) / step));
          i++
        ) {
          if (seen.has(i)) {
            const gap = Math.abs(seen.get(i) - y(i));
            reads++;
            shift = Math.max(shift, gap);
            if (gap > 0.01) passed++;
          }
          seen.set(i, y(i));
        }
      }
      const run = {
        id: c.id,
        length: round(length),
        marks: g.userData.boreFit?.filter(Boolean).length ?? 0,
        n: n + 1,
        runs: 0,
        max: 0,
        delta: 0,
        over: 0,
        jumps: [],
        drift: round(drift),
        shift: round(shift),
        reads,
        passed,
      };
      const { under, boreFit } = g.userData;
      for (let i = 1; i <= n; i++) {
        if (under[i] && !under[i - 1]) run.runs++;
        const grade = (100 * (y(i) - y(i - 1))) / step;
        const change =
          i > 1 ? Math.abs(grade - (100 * (y(i - 1) - y(i - 2))) / step) : 0;
        run.max = Math.max(run.max, Math.abs(grade));
        run.delta = Math.max(run.delta, change);
        if (Math.abs(grade) > 14.51 || change > 5) {
          if (run.jumps.length < 6)
            run.jumps.push([
              i,
              round(i * step),
              round(grade),
              round(change),
              under[i],
              boreFit?.[i],
            ]);
          run.over++;
        }
      }
      run.max = round(run.max);
      run.delta = round(run.delta);
      console.log(JSON.stringify(run));
    },
    { offline: process.env.NO_TUNNELS ? ["roads/t1/"] : [] },
  );
}
