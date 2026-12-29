// First differences in percent and change per indexed interval in
// percentage points. Inspect the whole loaded deck on repeated seeks.
import { inspectCourse } from "./geometry.mjs";
import { selected } from "./courses.mjs";

for (const c of selected()) {
  await inspectCourse(c, async ({ length, g, update }) => {
    const n = g.attributes.position.count / 2 - 1;
    const step = length / n;
    const seen = new Map();
    const stops = Math.ceil(length / 420);
    let reads = 0,
      changed = 0,
      maxShift = 0;
    const y = (i) => g.userData.deck(i / n) * 69;
    for (let k = 0; k <= 2 * stops; k++) {
      const t = 1 - Math.abs(1 - k / stops);
      await update(t);
      for (
        let i = Math.max(0, Math.ceil(t * n - 120 / step));
        i <= Math.min(n, Math.floor(t * n + 160 / step));
        i++
      ) {
        const h = y(i);
        if (seen.has(i)) {
          reads++;
          const shift = Math.abs(h - seen.get(i));
          maxShift = Math.max(maxShift, shift);
          if (shift > 0.01) changed++;
        }
        seen.set(i, h);
      }
    }
    let peak = 0,
      delta = 0,
      over = 0,
      sharp = 0,
      grade = 0;
    const faults = [];
    for (let i = 1; i <= n; i++) {
      const last = grade;
      grade = ((y(i) - y(i - 1)) * 100) / step;
      const d = i > 1 ? Math.abs(grade - last) : 0;
      peak = Math.max(peak, Math.abs(grade));
      delta = Math.max(delta, d);
      if (Math.abs(grade) > 14.51) over++;
      if (d > 5) sharp++;
      if ((d > 5 || Math.abs(grade) > 14.51) && faults.length < 6)
        faults.push([i * step, grade, d, g.userData.tags?.[i]]);
    }
    const round = (_, v) => (typeof v === "number" ? +v.toFixed(4) : v);
    console.log(
      JSON.stringify(
        {
          id: c.id,
          n,
          peak,
          delta,
          over,
          sharp,
          changed,
          reads,
          maxShift,
          faults,
        },
        round,
      ),
    );
  });
}
