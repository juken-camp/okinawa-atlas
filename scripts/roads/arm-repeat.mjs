// Measure the same junction after approaching, passing and revisiting
// it. Seeks and reversals exercise the 65 m neighbourhood refresh.
// The intersection probe stays tied to the surveyed node.
import { inspectCourse } from "./geometry.mjs";
import { armWalks, junctionSites } from "./arm-walks.mjs";
import { courses } from "./courses.mjs";

for (const [id, m, bearings] of junctionSites) {
  const course = courses.find((c) => c.id === id);
  await inspectCourse(
    { ...course, metres: m },
    async (ctx) => {
      const base = armWalks(ctx, m, bearings);
      const previous = new Set();
      for (const offset of [-142, 74, -72, 144, -1, 210, 0]) {
        const at = Math.max(0, Math.min(ctx.length, base.metres + offset));
        if (previous.has(at) && at !== base.metres) continue;
        previous.add(at);
        await ctx.update(at / ctx.length);
        const next = armWalks(ctx, m, bearings);
        let n = 0,
          shift = 0,
          drop = 0,
          found = 0,
          alt = 0;
        const changes = [];
        for (const [i, arm] of base.arms.entries())
          for (const [j, row] of arm.rows.entries())
            for (const side of ["left", "right"]) {
              const p = row[side],
                q = next.arms[i].rows[j][side];
              n++;
              shift = Math.max(shift, Math.abs(p.edge - q.edge));
              for (const [k, u] of p.marks.entries()) {
                const v = q.marks[k];
                if (u.exposed && !v.exposed) drop++;
                if (!u.exposed && v.exposed) found++;
                if (u.exposed && v.exposed)
                  alt = Math.max(alt, Math.abs(u.bed - v.bed));
              }
              if (Math.abs(p.edge - q.edge) > 0.15)
                changes.push([arm.heading, row.d, side, p.edge, q.edge]);
            }
        console.log(
          JSON.stringify({
            id,
            at,
            offset: Math.round(at - base.metres),
            n,
            shift: +shift.toFixed(3),
            alt: +alt.toFixed(3),
            drop,
            found,
            changes,
          }),
        );
      }
    },
    { trackArms: true },
  );
}
