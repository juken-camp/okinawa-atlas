// Reproduce the two optional terrain profiles using the same route,
// stationing and portal policy. Sample both the uncut field and the
// paired road vertices, removing the ribbon's 0.002 scene-unit lift.
import { inspectCourse } from "./geometry.mjs";
import { selected } from "./courses.mjs";

for (const c of selected()) {
  const profiles = [];
  for (const hillside of [false, true]) {
    await inspectCourse(
      c,
      ({ g, at, length, height }) => {
        const a = g.attributes.position,
          n = a.count / 2 - 1;
        const rows = Array.from({ length: n + 1 }, (_, i) => {
          const b = at(i / n);
          return [
            (length * i) / n,
            b.x * 128,
            b.z * 128,
            height(b.x, b.z) * 69,
            69 * a.getY(i * 2) - 0.138,
          ];
        });
        profiles.push(rows);
      },
      { sharedHeight: true, hillside, portalPairs: true },
    );
  }
  console.log(JSON.stringify({ id: c.id, profiles }));
}
