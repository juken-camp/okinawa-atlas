// Run separately on the two revisions, with the same shared terrain
// options. The post group is for scoring a frozen candidate only.
import { BRIDGE } from "../../drive/street-profile.ts";
import { inspectCourse } from "./geometry.mjs";
import { shelfRoutes } from "./shelf-routes.mjs";

const group = process.argv[2];
if (!["development", "post"].includes(group))
  throw Error("Expected one group: development or post");
const round = (m) => +m.toFixed(3);

for (const c of shelfRoutes().filter((r) => r.group === group)) {
  await inspectCourse(
    c,
    async ({ at, g, length, update }) => {
      // Visit every 128 m window before reading the final road mesh.
      for (let m = 0; m < length; m += 128)
        await update(Math.min(length - 0.1, m + 64) / length);
      const a = g.attributes.position,
        n = a.count / 2 - 1;
      const y = (i) => 69 * a.getY(2 * Math.min(n, i));
      const points = [];
      for (let m = 0; m <= length; m += 5) {
        const p = at(m / length),
          k = (m * n) / length,
          i = Math.floor(k),
          j = Math.round(k);
        const deck = y(i) + (k - i) * (y(i + 1) - y(i));
        const skip = !!((g.userData.tags[j] & BRIDGE) || g.userData.under[j]);
        points.push([round(p.x * 69), round(p.z * 69), round(deck), skip]);
      }
      console.log(
        JSON.stringify({ id: c.id, group, length: round(length), points }),
      );
    },
    { sharedHeight: true, hillside: true, portalPairs: true },
  );
}
