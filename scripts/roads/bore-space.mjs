// Check the complete road scene through the tunnel. tunnel-space.mjs
// isolates the lining. An upper road or a return wall can also cross
// the bore when the ground and the travel profile use different heights.
import { createHash } from "node:crypto";
import { Vector3 } from "three";
import { inspectCourse } from "./geometry.mjs";
import { tunnelRoutes } from "./tunnel-routes.mjs";
import { installSpace } from "./space.mjs";
const base = {},
  current = { roadSpaceLane: true };
installSpace(base);
installSpace(current);
const list = process.env.COURSES && process.env.COURSES.split(",");
const routes = tunnelRoutes().filter((c) => !list || list.includes(c.id));
if (!routes.length) throw Error("No tunnel selection");
for (const course of routes) {
  await inspectCourse(
    { ...course, metres: 0 },
    async ({ scene, at, g, length, update }) => {
      const main = scene.children.find((x) => x.geometry === g);
      const road = { at, length, t: 0, deck: g.userData.deck };
      const camera = { position: new Vector3(), userData: { road } };
      const surface = createHash("sha256");
      const runs = [base, current].map(() => ({
        stations: 0,
        tunnel: 0,
        body: 0,
        bore: 0,
        reversals: 0,
        groups: [],
      }));
      const end = Math.floor(2 * length);
      for (let a = 0; a <= end; a += 600) {
        const b = Math.min(a + 599, end);
        road.t = ((a + b) * 0.25) / length;
        await update(road.t);
        scene.updateMatrixWorld(true);
        for (const name of ["position", "roadWidth", "offsetM"]) {
          const v = g.attributes[name].array;
          surface.update(Buffer.from(v.buffer, v.byteOffset, v.byteLength));
        }
        for (const [i, probe] of [base, current].entries()) {
          const r = probe.inspectRoadSpace(scene, main, camera, [a, b], 0.47);
          const out = runs[i];
          out.stations += r.body;
          out.tunnel += r.bore;
          out.body += r.contacts;
          out.bore += r.overlap;
          out.reversals += r.reversals ?? 0;
          for (const row of r.groups) {
            if (!row.body.length && !row.bore.length) continue;
            out.groups.push({
              mesh: row.name || row.attributes,
              body: row.body,
              bore: row.bore,
            });
          }
        }
      }
      if (runs.some((r) => r.body || r.bore || r.reversals))
        process.exitCode = 1;
      console.log(
        JSON.stringify({
          id: course.id,
          model: surface.digest("hex"),
          base: runs[0],
          lane: runs[1],
        }),
      );
    },
  );
}
