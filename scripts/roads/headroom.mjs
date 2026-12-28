// Clearance of the illustrated steel above both the center line and
// walking / driving target. Tests the actual triangles in the CPU model.
import { Raycaster, Vector3 } from "three";
import { inspectCourse } from "./geometry.mjs";
import { bridgeRoutes } from "./bridge-routes.mjs";

const round = (n) => (Number.isFinite(n) ? Math.round(n * 1000) / 1000 : null);
for (const c of bridgeRoutes()) {
  if (!/^bridge-(ikei|sesoko)-/.test(c.id)) continue;
  await inspectCourse(c, ({ scene, g, length, at }) => {
    const steel = scene.getObjectByName("road-steel");
    const ray = new Raycaster();
    steel?.updateMatrixWorld(true);
    const off = g.attributes.offsetM;
    const n = off.count / 2 - 1;
    const steelTriangles = steel?.geometry.index?.count / 3 || 0;
    for (const line of ["centre", "track"]) {
      let checks = 0,
        first = Infinity,
        last = -Infinity,
        low = Infinity,
        high = -Infinity,
        meets = 0;
      for (let k = 0; k < length; k += 0.25) {
        const t = k / length;
        const p = at(t);
        p.y = g.userData.deck(t);
        if (line === "track") {
          const a = at(Math.min(t + 1 / length, 1))
            .sub(at(Math.max(0, t - 1 / length)))
            .normalize();
          const i = t * n,
            f = i % 1;
          const d =
            (off.getX(Math.floor(i) * 2) * (1 - f) +
              off.getX(Math.ceil(i) * 2) * f) /
            69;
          p.x += a.z * d;
          p.z -= a.x * d;
        }
        checks++;
        ray.set(p, new Vector3(0, 1, 0));
        const hit = steel?.visible && ray.intersectObject(steel, false)[0];
        if (!hit) continue;
        meets++;
        low = Math.min(low, hit.distance * 69);
        high = Math.max(high, hit.distance * 69);
        const m = (c.reverse ? 1 - t : t) * c.structure;
        first = Math.min(first, m);
        last = Math.max(last, m);
      }
      console.log(
        JSON.stringify({
          course: c.id,
          line,
          steelTriangles,
          checks,
          meets,
          first: round(first),
          last: round(last),
          low: round(low),
          high: round(high),
        }),
      );
    }
  });
}
