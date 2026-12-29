// Compare physical locations in the old and refreshed road windows.
// Force a new description after the normal 65 m refresh boundary, with
// terrain, survey, walls, time and route unchanged. The diagnostic does
// not interpolate between answers or wait for the next animation frame.
import { pathToFileURL } from "node:url";
import { selected } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";

export function rolling(
  c,
  first = 0,
  last = Infinity,
  stride = 66,
  extra = {},
) {
  return inspectCourse(
    { ...c, metres: first },
    async ({ g, length, update }) => {
      const { position, offsetM, roadWidth, vergeM } = g.attributes;
      const n = position.count / 2 - 1;
      const k = length / n;
      const state = {
        id: c.id,
        status: g.userData.walkPlanStatus ?? "local",
        n: 0,
        windows: 0,
        flip: 0,
        moved: 0,
        max: 0,
        edge: 0,
        y: 0,
        width: 0,
        first: [],
        worst: null,
      };
      const read = (i) => {
        const j = i * 2;
        return [
          offsetM.getX(j),
          roadWidth.getX(j),
          vergeM.getX(j),
          vergeM.getY(j),
          position.getY(j) * 69,
        ];
      };
      if (!(stride > 0)) throw Error("invalid spacing");
      const end = Math.min(last, length);
      for (let s = first; s < end; s += stride) {
        const target = Math.min(end, s + stride);
        const a = Math.max(0, Math.ceil((target - 12) / k)),
          b = Math.min(n, Math.floor((target + 12) / k));
        const prev = [];
        for (let i = a; i <= b; i++) prev.push(read(i));
        await update(target / length);
        let jump = 0,
          worst;
        for (let i = a; i <= b; i++) {
          const p = prev[i - a],
            q = read(i),
            d = Math.abs(q[0] - p[0]);
          state.n++;
          state.width = Math.max(state.width, Math.abs(p[1] - q[1]));
          state.edge = Math.max(
            state.edge,
            Math.abs(p[2] - q[2]),
            Math.abs(p[3] - q[3]),
          );
          state.y = Math.max(state.y, Math.abs(p[4] - q[4]));
          if (d > 0.1) state.moved++;
          if (p[0] * q[0] < -0.04) state.flip++;
          if (d > jump) {
            jump = d;
            worst = { s, target, m: i * k, before: p, after: q };
          }
        }
        if (jump > state.max) {
          state.max = jump;
          state.worst = worst;
        }
        if (jump > 0.1) {
          if (state.first.length < 5)
            state.first.push([
              s,
              target,
              worst.m,
              worst.before[0],
              worst.after[0],
            ]);
          if (process.env.DETAIL)
            console.error(c.id, s, worst.m, worst.before, worst.after);
        }
        state.windows++;
      }
      return state;
    },
    extra,
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of selected())
    console.log(
      JSON.stringify(
        await rolling(
          c,
          Number(process.env.FIRST ?? 0),
          Number(process.env.LAST ?? Infinity),
          Number(process.env.STRIDE ?? 66),
        ),
        (_, v) => (typeof v === "number" ? +v.toFixed(5) : v),
      ),
    );
}
