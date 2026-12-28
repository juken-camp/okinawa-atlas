import test from "node:test";
import assert from "node:assert/strict";
import { Raycaster, Vector3 } from "three";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { bridgeRoutes } from "../../scripts/roads/bridge-routes.mjs";

const bridges = bridgeRoutes();
const find = (id) => bridges.find((c) => c.id === "bridge-" + id);
for (const [name, m, start, end, high] of [
  ["ikei", 198.35, 36.35, 126.35, 10],
  ["sesoko", 762, 285.8, 427.3, 16],
])
  for (const mode of ["car", "walk-rev"]) {
    test(
      name +
        " " +
        mode +
        " passes below the raised span in the correct orientation",
      async () => {
        await inspectCourse(
          find(name + "-" + mode),
          async ({ g, scene, at, update }) => {
            const mesh = scene.getObjectByName("road-steel");
            assert.ok(mesh?.visible, "arch missing from rendered street");
            mesh.updateMatrixWorld(true);
            const ray = new Raycaster();
            const points = [];
            for (let k = 0; k <= m; k += 0.25) {
              const t = mode.endsWith("-rev") ? 1 - k / m : k / m;
              const p = at(t);
              p.y = g.userData.deck(t);
              ray.set(p, new Vector3(0, 1, 0));
              const hit = ray.intersectObject(mesh, false)[0];
              if (hit) {
                const clearance = 69 * hit.distance;
                assert.ok(clearance >= 4.8, "low brace at " + k);
                assert.ok(k > start && k < end, "longitudinal offset at " + k);
                points.push([k, clearance]);
              }
            }
            assert.ok(
              points.length >= 6 && Math.max(...points.map((p) => p[1])) > high,
            );
            const first = points[0][0],
              last = points.at(-1)[0];
            assert.ok(
              Math.abs(first + last - (start + end)) < 5,
              "misplaced crown",
            );
            const before = Array.from(mesh.geometry.attributes.position.array);
            await update(0);
            await update(0.46);
            assert.ok(
              mesh.visible &&
                mesh.geometry.attributes.position.array.every(Number.isFinite),
            );
            assert.equal(
              before.length,
              mesh.geometry.attributes.position.array.length,
            );
          },
        );
      },
    );
  }
for (const [name, m] of [
  ["warumi", 150],
  ["aka", 265],
  ["kurima", 1074],
]) {
  test(
    name + " spans the navigation channel and has supports on both sides",
    async () => {
      await inspectCourse(
        { ...find(name + "-car"), metres: m },
        ({ g, scene, at }) => {
          const mesh = scene.getObjectByName("road-details");
          mesh.updateMatrixWorld(true);
          const ray = new Raycaster();
          const depth = (m) => {
            const t = m / find(name + "-car").structure;
            const p = at(t);
            p.y = -4 / 69;
            ray.set(p, new Vector3(0, 1, 0));
            return (
              69 *
              (g.userData.deck(t) -
                (ray.intersectObject(mesh, false)[0]?.point.y ?? Infinity))
            );
          };
          assert.ok(
            depth(m) > 1.3 && depth(m) < 8,
            "girder depth over water " + depth(m),
          );
          const step = name === "warumi" ? 95 : name === "aka" ? 62.5 : 35;
          for (const d of [-1, 1]) {
            const depths = Array.from({ length: 19 }, (_, k) =>
              depth(m + d * step + k * 0.25 - 2.25),
            );
            assert.ok(Math.max(...depths) > 10, "support missing");
          }
        },
      );
    },
  );
}
