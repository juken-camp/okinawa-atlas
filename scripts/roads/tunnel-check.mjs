// Public-graph geometry inputs as used in the scene. A terrain comparison
// measures the difference from the hill surface, not clearance to an object.
import { inspectCourse } from "./geometry.mjs";
import { tunnelRoutes } from "./tunnel-routes.mjs";
const precision = (x) => Number(x.toFixed(3));
const previous = new Map();
for (const c of tunnelRoutes()) {
  if (process.env.COURSES && !process.env.COURSES.split(",").includes(c.id))
    continue;
  await inspectCourse(
    c,
    async ({ g, length, update, height, at }) => {
      const { position: p, offsetM: o, roadWidth: w } = g.attributes;
      const dy = (i) => p.getY(i * 2) * 69;
      const n = p.count / 2 - 1,
        step = length / n,
        under = g.userData.under,
        initial = Array.from({ length: n + 1 }, (_, i) => dy(i));
      const cells = Math.ceil(length / 510);
      let late = 0,
        deck = 0,
        diff = 0,
        first = n,
        last = 0,
        marks = 0,
        run = 0,
        grade = 0,
        swell = 0,
        approach = 0,
        bore = 0,
        blind = 0,
        limit = 0,
        error = 0,
        fitted = 0,
        rough = 0;
      let walk = Infinity;
      for (let cell = 0; cell <= cells; cell++) {
        await update(cell / cells);
        for (let i = 0; i <= n; i++) {
          if (Math.round((i * cells) / n) !== cell) continue;
          const m = i * step,
            h = dy(i),
            slope = i ? (h - dy(i - 1)) / step : 0;
          if (Math.abs(h - initial[i]) > 0.01) late++;
          if (Math.abs(h - g.userData.deck(i / n) * 69) > 0.001) deck++;
          const pos = at(i / n);
          const excess = height(pos.x, pos.z) * 69 - h;
          if (!under[i]) {
            if (i) approach = Math.max(approach, Math.abs(slope));
            continue;
          }
          if (i === 0 || !under[i - 1]) run++;
          first = Math.min(first, i);
          last = Math.max(last, i);
          marks++;
          if (g.userData.boreFit?.[i]) fitted++;
          if (under[i - 1]) {
            if (Math.abs(slope) > 0.11) limit++;
            grade = Math.max(grade, Math.abs(slope));
            if (under[i - 2])
              rough = Math.max(
                rough,
                Math.abs(slope - (dy(i - 1) - dy(i - 2)) / step),
              );
          }
          const room = w.getX(i * 2) / 2 + 0.68 - Math.abs(o.getX(i * 2));
          if (c.mode === "walk") {
            walk = Math.min(walk, room);
            if (room < 0.3) blind++;
          }
          if (!Number.isFinite(h) || m < 0) error++;
          if (excess > 0.6) bore++;
          swell = Math.max(swell, -excess);
        }
      }
      for (let i = first; i <= last; i++) {
        const y =
          dy(first) +
          ((dy(last) - dy(first)) * (i - first)) / (last - first || 1);
        diff = Math.max(diff, Math.abs(dy(i) - y));
      }
      const id = c.id.replace(/-rev$/, "");
      let reverse = null;
      if (!c.reverse)
        previous.set(
          id,
          Array.from({ length: n + 1 }, (_, i) => dy(i)),
        );
      else if (previous.get(id)?.length === n + 1)
        reverse = precision(
          Math.max(...previous.get(id).map((h, i) => Math.abs(h - dy(n - i)))),
        );
      console.log(
        JSON.stringify({
          id: c.id,
          length: precision(length),
          n: n + 1,
          marked: marks,
          fit: fitted,
          run,
          late,
          bad: deck + error,
          span: precision(step * (last - first)),
          rise: precision(dy(last) - dy(first)),
          max: precision(grade * 100),
          approach: precision(approach * 100),
          variation: precision(rough * 100),
          over11: limit,
          chord: precision(diff),
          above: precision(swell),
          buried: bore,
          walkRoom: c.mode === "walk" ? precision(walk) : null,
          close: blind,
          reverse,
        }),
      );
    },
    { offline: process.env.NO_TUNNELS ? ["roads/t1/"] : [] },
  );
}
