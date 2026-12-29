// Report residuals against the *input* ground when b2 is unavailable.
// These are internal consistency checks. Both height products make use
// of the same DEM and are not independent field observations.
import { pathToFileURL } from "node:url";
import { selected } from "./courses.mjs";
import { fittedTerrain, inspectCourse } from "./geometry.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";
import { earthworkFor } from "../../drive/roads/earthwork-field.ts";
const mm = (x) => +x.toFixed(3);
export async function missingGrades(c, available = false) {
  return inspectCourse(
    c,
    async ({ g, length, at, height, update }) => {
      const lift = earthworkFor(height);
      if (!lift) throw Error("No shared field here");
      const n = g.attributes.position.count / 2 - 1;
      for (let s = 0; s < length + 300; s += 300)
        await update(Math.min(1, s / length));
      const data = [];
      for (let m = 0; m < length; m++) {
        const t = m / length,
          { x, z } = at(t),
          i = Math.round(t * n);
        const b = g.userData.tags[i] & BRIDGE;
        const h = height(x, z) * 69,
          y = 69 * g.userData.deck(t);
        data.push({
          m,
          bridge: b,
          land: mm(h),
          y: mm(y),
          lift: mm(lift.rise(x, z) * 69),
          cut: mm(h - y),
        });
      }
      const ranges = (filter) => {
        const spans = [];
        for (const r of data)
          if (filter(r)) {
            const last = spans.at(-1);
            if (last?.[1] === r.m - 1) last[1] = r.m;
            else spans.push([r.m, r.m]);
          }
        return spans;
      };
      const anchors = data.filter((q) => q.lift > 0.6);
      const valley = anchors.filter((q) => q.cut > 0.45);
      return {
        id: c.id,
        n: anchors.length,
        over: valley.length,
        peak: mm(Math.max(0, ...anchors.map((q) => q.cut))),
        beg: ranges((q) => q.lift > 0.6 && q.cut > 0.45),
        spans: ranges((q) => q.bridge),
        ...(process.env.DETAIL ? { data } : {}),
      };
    },
    {
      offline: available ? [] : ["roads/b2/"],
      height: fittedTerrain(c.area, process.env.FIELD_ONLY !== "1"),
    },
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const c of selected())
    console.log(
      JSON.stringify(await missingGrades(c, process.env.WITH_DECK === "1")),
    );
