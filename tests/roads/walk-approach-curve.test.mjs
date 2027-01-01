import assert from "node:assert/strict";
import { test } from "node:test";
import { bridgeWalks } from "../../scripts/roads/bridge-walks.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { localSurfaces } from "../../scripts/roads/branch-contact.mjs";
import { coord, plan, pathAt } from "../../scripts/roads/courses.mjs";

// Stop on the landward footway, 17 to 22 m before the mapped
// bridge path. Compare to a route continuing along the same graph.
for (const [key, name, m] of [
  ["coast1196396535", "平安座海中大橋の屈曲", 46.89],
  ["coast1196396507", "世開橋の取付", 42.5],
  ["sesoko", "瀬底大橋の坂", 42.41],
]) {
  const full = bridgeWalks().find((c) => c.id === "outer-" + key);
  for (const reverse of [false, true])
    test(
      name + "の手前で歩道がつながる " + (reverse ? "復" : "往"),
      async () => {
        const { route } = plan(full);
        const { at } = pathAt(route);
        const pin = (k) => ({ ...coord(at(k / route.length)), name });
        const partial = {
          ...full,
          id: "walk-before-span",
          from: pin(reverse ? m : 12.49),
          to: pin(reverse ? 12.49 : m),
        };
        const options = { sharedHeight: reverse };
        let goal;
        await inspectCourse(
          full,
          async ({ g }) => {
            goal = Array.from(
              { length: 209 },
              (_, i) => 69 * g.userData.deck((m + i / 8) / route.length),
            );
          },
          options,
        );
        await inspectCourse(
          partial,
          async (ctx) => {
            const { g, length, update } = ctx;
            assert.ok(Math.abs(length - (m - 12.49)) < 0.025);
            for (const d of [3, length - 3, 3]) {
              await update(reverse ? d / length : 1 - d / length);
              const {
                p,
                route: guide,
                details,
                branches,
                ground,
                visible,
              } = localSurfaces(ctx, reverse ? 3 : length - 3, 32);
              for (const h of [-0.3, 0, 0.3]) {
                let previous;
                for (let j = -32; j < goal.length; j++) {
                  const u = (m + j / 8) / route.length;
                  const q = at(u);
                  const direction = at(u + 1.56 / route.length)
                    .sub(at(u - 1.56 / route.length))
                    .normalize();
                  const x = 69 * (q.x - p.x) + direction.z * h,
                    z = 69 * (q.z - p.z) - direction.x * h;
                  const road = guide(x, z, visible);
                  const top = Math.max(
                    details(x, z) ?? -Infinity,
                    branches(x, z) ?? -Infinity,
                    ground(x, z),
                  );
                  if (j < 0)
                    assert.ok(
                      road > top + 0.001,
                      JSON.stringify({ j, h, road, top }),
                    );
                  const y = Math.max(top, road ?? -Infinity);
                  if (j >= 0)
                    assert.ok(
                      Math.abs(y - goal[j]) < 0.35,
                      JSON.stringify({ j, h, y, reference: goal[j] }),
                    );
                  if (previous !== undefined)
                    assert.ok(
                      Math.abs(y - previous) < 0.05,
                      JSON.stringify({ j, h, y, previous }),
                    );
                  previous = y;
                }
              }
              assert.equal(g.userData.bridgeCount, 0);
            }
          },
          options,
        );
      },
    );
}
