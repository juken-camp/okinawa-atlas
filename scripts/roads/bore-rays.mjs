// Sight lines under six surface crossings. Visibility and swept-volume
// clearance are separate checks. An obstruction above the driver's head
// can block a lamp or extend across the top of the inner wall.
import { Raycaster, Vector3 } from "three";
import { inspectCourse } from "./geometry.mjs";
import { tunnelRoutes } from "./tunnel-routes.mjs";
import { surfaceAt } from "./contact.mjs";
const focus = [
  ["bangoe", 212],
  ["nishihara-n", 76.24],
  ["nishihara-s", 163.26],
  ["shikina-w", 560.86],
  ["shikina-e", 116.98],
  ["okita", 38.98],
];
const ray = new Raycaster(undefined, undefined, 0.01 / 69, 18 / 69);
for (const [name, m] of focus) {
  const c = tunnelRoutes().find((c) => c.id === "pass-" + name + "-car");
  if (process.env.COURSES && !process.env.COURSES.split(",").includes(c.id))
    continue;
  await inspectCourse(
    { ...c, metres: m },
    async ({ scene, g, length, at, height }) => {
      scene.updateMatrixWorld(true);
      const tube = scene.getObjectByName("road-lining");
      const branch = scene.children.find(
        (o) => o.geometry?.attributes.carriage,
      );
      const blockers = scene.children.filter(
        (o) =>
          o.visible &&
          (o === branch ||
            o.name === "road-details" ||
            o.name === "road-steel"),
      );
      const { position, offsetM, roadWidth } = g.attributes;
      const misses = [],
        blocked = [];
      const layers = [];
      let rays = 0;
      for (const delta of [-6, 0, 6]) {
        const t = (m + delta) / length,
          base = g.userData.deck(t) * 69;
        const p = at(t),
          v = at(t + 0.25 / length)
            .sub(at(t - 0.25 / length))
            .normalize();
        const i = Math.round(t * (position.count / 2 - 1)),
          half = roadWidth.getX(2 * i) / 2;
        const top = surfaceAt(branch.geometry, p.x, p.z, 0, 0, 12)(0, 0);
        layers.push({
          delta,
          floor: base,
          terrain: height(p.x, p.z) * 69,
          top,
          fit: g.userData.boreFit?.[i],
        });
        for (const [lateral, h] of [
          [offsetM.getX(2 * i), 1.449],
          [0.85 * half, 1.63],
          [-0.85 * half, 1.63],
        ]) {
          const eye = new Vector3(
            p.x + (lateral * v.z) / 69,
            (base + h) / 69,
            p.z - (lateral * v.x) / 69,
          );
          for (const side of [-1, 1])
            for (const a of [-0.7, 0, 0.7])
              for (const b of [0, 0.45, 1.1]) {
                const direction = new Vector3(
                  side * v.z + a * v.x,
                  b,
                  -side * v.x + a * v.z,
                ).normalize();
                ray.set(eye, direction);
                rays++;
                const wall = ray.intersectObject(tube, false)[0];
                if (!wall) {
                  misses.push([delta, lateral, side, a, b]);
                  continue;
                }
                const face = ray.intersectObjects(blockers, false)[0];
                if (face && face.distance < wall.distance - 1e-5)
                  blocked.push([
                    delta,
                    lateral,
                    side,
                    a,
                    b,
                    face.object.name || "branch",
                    69 * face.distance,
                    69 * wall.distance,
                  ]);
              }
        }
      }
      if (misses.length || blocked.length) process.exitCode = 1;
      console.log(
        JSON.stringify({
          id: c.id,
          m,
          layers,
          rays,
          missing: misses.length,
          through: blocked.length,
          misses: misses.slice(0, 4),
          blocked: blocked.slice(0, 4),
        }),
      );
    },
  );
}
