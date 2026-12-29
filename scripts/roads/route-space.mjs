// Walk each road surface in 0.5 m steps. Compare the driver's or
// pedestrian's swept volume with the geometry used in that display window.
import { pathToFileURL } from "node:url";
import { Vector3 } from "three";
import { selected } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";
import { installSpace } from "./space.mjs";
const target = {};
installSpace(target);
export function routeSpace(c, start = 0, end = Infinity, trace = false) {
  return inspectCourse(
    { ...c, metres: start },
    async ({ g, at, length, scene, update }) => {
      const road = { at, length, t: 0, deck: g.userData.deck };
      const camera = { position: new Vector3(), userData: { road } };
      const main = scene.children.find((m) => m.geometry === g);
      let n = 0,
        hits = 0;
      const contacts = [];
      const last = Math.floor(Math.min(end, length) * 2);
      for (let a = Math.ceil(Math.max(0, start) * 2); a <= last; a += 600) {
        const b = Math.min(last, a + 599);
        road.t = ((a + b) * 0.25) / length;
        await update(road.t);
        scene.updateMatrixWorld(true);
        const q = target.inspectRoadSpace(
          scene,
          main,
          camera,
          [a, b],
          0.47,
          trace,
        );
        n += q.body;
        hits += q.contacts;
        for (const row of q.groups) {
          if (!row.body.length) continue;
          const kind =
            row.name ||
            (row.attributes.includes("carriage") ? "branch" : row.attributes);
          contacts.push({
            kind,
            n: row.body.length,
            a: row.body[0],
            b: row.body.at(-1),
            first: row.first,
          });
        }
      }
      return { id: c.id, n, hits, contacts };
    },
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of selected())
    console.log(
      JSON.stringify(
        await routeSpace(
          c,
          Number(process.env.FIRST ?? 0),
          Number(process.env.LAST ?? Infinity),
          !!process.env.TRACE,
        ),
        (_, v) => (typeof v === "number" ? +v.toFixed(4) : v),
      ),
    );
}
