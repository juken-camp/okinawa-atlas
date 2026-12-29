// Ordinary, station-matched road grade diagnostics for an external DEM.
// Keep bridges / tunnels visible in the output but out of ground error.
import { statSync } from "node:fs";
import { inspectCourse } from "./geometry.mjs";
import { selected } from "./courses.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";
const mm = (x) => +x.toFixed(3);
for (const c of selected()) {
  const row = await inspectCourse(
    { ...c, metres: 0 },
    async ({ g, at, length, height, update, requests, preload }) => {
      const data = g.userData,
        points = [];
      const n = g.attributes.position.count / 2 - 1;
      let next = -1;
      const stride = +(process.env.STRIDE ?? 5);
      if (!(stride > 0)) throw Error("invalid stride");
      for (
        let m = +(process.env.FIRST ?? 0);
        m <= Math.min(length, +(process.env.LAST ?? Infinity));
        m += stride
      ) {
        if (m >= next) {
          const step = Math.min(m + 64, length);
          await update(step / length);
          next = step + 60;
        }
        const t = m / length,
          p = at(t),
          i = Math.round(n * t);
        const skip = data.tags[i] & BRIDGE ? 1 : data.under[i] ? 2 : 0;
        points.push([
          m,
          mm(p.x * 69),
          mm(p.z * 69),
          mm(height(p.x, p.z) * 69),
          mm(data.deck(t) * 69),
          skip,
          mm(g.attributes.roadWidth.getX(i * 2)),
          mm(g.attributes.offsetM.getX(i * 2)),
        ]);
      }
      const files = new Set(
        [...preload, ...requests].flatMap((s) => {
          const i = s.indexOf("roads/h1/");
          return i < 0 ? [] : [s.slice(i)];
        }),
      );
      let bytes = 0;
      for (const s of files) bytes += statSync("public/" + s).size;
      return {
        id: c.id,
        area: c.area,
        length: mm(length),
        status: data.reliefStatus ?? "base",
        pages: files.size,
        bytes,
        points,
      };
    },
  );
  console.log(JSON.stringify(row));
}
