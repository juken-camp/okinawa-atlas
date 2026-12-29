// Check support, grades and recovery after changing the order of the tiles.
// The interval is a field measurement window on the eastern causeway.
// It has no counterpart in the runtime.
import { pathToFileURL } from "node:url";
import { inspectCourse } from "./geometry.mjs";
import { selected } from "./courses.mjs";
import { foundationGap } from "./contact.mjs";

export function section(
  c,
  { backwards = false, inspectSupport = false, offline = [] } = {},
) {
  return inspectCourse(
    { ...c, metres: backwards ? 1800 : 0 },
    async (ctx) => {
      const { g, length, at, height, update, scene } = ctx;
      const p = g.attributes.position,
        n = p.count / 2 - 1,
        step = length / n;
      const rev = c.id.endsWith("-rev");
      const y = (i) => 69 * p.getY(2 * i);
      const slope = (i) => (100 * (y(i) - y(i - 1))) / step;
      let worst = 0,
        delta = 0,
        where = 0;
      const stages = [];
      for (const t of backwards
        ? [1, 0.7, 0.3, 0, 1, 0]
        : [0, 0.3, 0.7, 1, 0, 1]) {
        await update(t);
        let peak = 0;
        for (let i = 1; i <= n; i++) {
          const h = Math.abs(slope(i));
          peak = Math.max(peak, h);
          if (h > worst) {
            worst = h;
            where = i * step;
          }
          if (i > 1) delta = Math.max(delta, Math.abs(slope(i) - slope(i - 1)));
        }
        stages.push([
          t,
          peak,
          g.userData.formations ?? 0,
          g.userData.landings ?? 0,
        ]);
      }
      const levels = Array.from({ length: n + 1 }, (_, i) => y(i));
      const profile = [];
      let over = 0,
        high = 0,
        open = 0,
        support = 0,
        peak = 0;
      if (inspectSupport) {
        for (let first = 672; first <= 1556; first += 96) {
          const distance = (k) => (rev ? length - k : k);
          const t = distance(first + 48) / length;
          await update(t);
          const origin = at(t),
            pad = foundationGap(scene, origin, 100, "road-details");
          for (let m = first; m < first + 96 && m <= 1556; m++) {
            const t = distance(m) / length,
              { x, z } = at(t),
              deck = g.userData.deck(t) * 69;
            const soil = height(x, z) * 69;
            const gap = pad(
              (x - origin.x) * 69,
              (z - origin.z) * 69,
              deck,
              soil,
            );
            profile.push([m, x * 128, z * 128, deck, soil, gap]);
            if (deck - soil > 0.27) high++;
            if (gap > 0.27) open++;
            if (gap < -0.02) over++;
            peak = Math.max(gap, peak);
            support++;
          }
        }
      }
      return {
        id: c.id,
        length,
        step,
        worst,
        delta,
        where,
        stages,
        open,
        over,
        high,
        peak,
        support,
        profile,
        levels,
      };
    },
    { offline },
  );
}
export async function bankWalk(c) {
  const a = await section(c, { inspectSupport: c.mode === "walk" });
  const b = await section(c, { backwards: true });
  const order = Math.max(...a.levels.map((v, i) => Math.abs(v - b.levels[i])));
  const { levels, profile, ...data } = a;
  return {
    ...data,
    order,
    reversePeak: b.worst,
    reverseChange: b.delta,
    profile: process.env.DETAIL ? profile : undefined,
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const c of selected()) {
    const q = await bankWalk(c);
    console.log(
      JSON.stringify(q, (_, v) => (typeof v === "number" ? +v.toFixed(6) : v)),
    );
  }
