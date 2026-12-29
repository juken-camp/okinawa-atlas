// Consistency with the side explicitly mapped by a separate sidewalk
// axis, not external truth. Keep the denominator and unknowns explicit.
import { statSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { selected } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";
export function walkingSide(c) {
  return inspectCourse(
    { ...c, metres: 0 },
    async ({ g, at, length, update, requests }) => {
      const { position, offsetM, roadWidth, markM, crossingM } = g.attributes;
      const n = position.count / 2 - 1,
        k = length / n;
      const summary = {
        id: c.id,
        n: n + 1,
        plan: !!g.userData.walkSides,
        bytes: 0,
        pages: 0,
        unknown: 0,
        both: 0,
        one: 0,
        same: 0,
        over: 0,
        inside: 0,
        big: 0,
        max: 0,
        changes: [],
        unsupported: [],
      };
      const seen = new Set();
      let prev = 0,
        side = 0,
        station = -100;
      for (let i = 0; i <= n; i++) {
        const m = i * k,
          t = i / n;
        if (m > station + 45) {
          station = Math.min(length, m + 38);
          await update(station / length);
        }
        const j = 2 * i;
        const d = offsetM.getX(j);
        const half = roadWidth.getX(j) * 0.5;
        const sign = Math.sign(d);
        const known = g.userData.sideBasis[i];
        if (!known) summary.unknown++;
        else if (known === 3) summary.both++;
        else {
          summary.one++;
          if ((known === 1 ? -1 : 1) === sign) {
            summary.same++;
            if (Math.abs(d) >= half + 0.16) summary.over++;
          }
        }
        if (i) {
          const diff = Math.abs(prev - d);
          summary.max = Math.max(summary.max, diff);
          if (diff > 0.4) summary.big++;
        }
        if (half >= 1.3 && Math.abs(d) < half - 0.6) summary.inside++;
        if (sign && side && side !== sign) {
          let cross = false,
            turn = false,
            foot = false;
          for (let q = Math.max(i - 3, 0); q <= Math.min(n, i + 3); q++) {
            if (markM.getZ(q * 2) > 0 && Math.abs(crossingM.getX(q * 2)) <= 2.5)
              cross = true;
            if (roadWidth.getX(q * 2) < 2.6) foot = true;
            const a = at((q + 1) / n)
              .sub(at((q - 1) / n))
              .normalize();
            const b = at((q + 3) / n)
              .sub(at((q + 1) / n))
              .normalize();
            if (a.dot(b) < 0.55) turn = true;
          }
          summary.changes.push([
            +m.toFixed(1),
            cross ? "paint" : turn ? "turn" : foot ? "path" : "unconfirmed",
          ]);
          if (!cross && !turn && !foot) summary.unsupported.push(m);
        }
        side = sign;
        prev = d;
      }
      for (const path of requests.filter((s) => s.startsWith("roads/a1/"))) {
        if (seen.has(path)) continue;
        seen.add(path);
        summary.pages++;
        summary.bytes += statSync("public/" + path).size;
      }
      return summary;
    },
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of selected())
    if (c.mode === "walk")
      console.log(
        JSON.stringify(await walkingSide(c), (_, q) =>
          typeof q === "number" ? +q.toFixed(4) : q,
        ),
      );
}
