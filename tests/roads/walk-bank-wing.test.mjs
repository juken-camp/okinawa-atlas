import assert from "node:assert/strict";
import { test } from "node:test";
import { bridgeWalks } from "../../scripts/roads/bridge-walks.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { localSurfaces } from "../../scripts/roads/branch-contact.mjs";
import { coord, plan, pathAt } from "../../scripts/roads/courses.mjs";

// Cross the widened shoulder of the mapped causeway outside the deck.
// Exercise the route, forward extension and an uninterrupted walk.
// Chainages refer to the public through trips, in metres. The short
// connection uses just the two terminal sections.
for (const [way, m, end, stop] of [
  [1196396535, 46.89, "平安座海中大橋東"],
  [1196396566, 46.96, "平安座海中大橋西"],
  [1196396535, 58.99, "平安座海中大橋東・短い接続", true],
  [1196396507, 183.04, "世開橋西"],
]) {
  const full = bridgeWalks().find((c) => c.id === "outer-coast" + way);
  const { route } = plan(full);
  const { at } = pathAt(route);
  const pin = (k) => ({ ...coord(at(k / route.length)), name: end });
  for (const through of stop ? [false] : [false, true])
    test(
      end + "の歩道と車道の間に土台が続く " + (through ? "通過" : "手前"),
      async () => {
        const before = m < route.length * 0.5;
        const c = through
          ? { ...full, from: full.to, to: full.from }
          : before
            ? { ...full, from: pin(12.49), to: pin(m) }
            : { ...full, from: pin(m), to: pin(m + 34.4) };
        const length = plan(c).route.length;
        const metres = through ? length - m : before ? length - 3 : 3;
        await inspectCourse(
          { ...c, metres },
          async (ctx) => {
            const {
              p,
              route: guide,
              details,
              branches,
              ground,
              visible,
            } = localSurfaces(ctx, metres, 28);
            for (let j = -44; j <= 26; j++) {
              const u = (m + (before ? j : -j) / 4) / route.length,
                q = at(u);
              const dir = at(u + 0.4 / route.length)
                .sub(at(u - 0.4 / route.length))
                .normalize();
              let bottom = Infinity,
                walk,
                road;
              for (let i = 0; i <= 62; i++) {
                const x = 69 * (q.x - p.x) - (dir.z * i) / 10,
                  z = 69 * (q.z - p.z) + (dir.x * i) / 10;
                const ribbon = guide(x, z, visible),
                  base = details(x, z),
                  asphalt = branches(x, z);
                const top = Math.max(
                  ground(x, z),
                  base ?? -Infinity,
                  asphalt ?? -Infinity,
                  ribbon ?? -Infinity,
                );
                if (!i) walk = top;
                if (asphalt != null) {
                  assert.equal(top, asphalt);
                  road = top;
                  break;
                }
                if ((through || j < 0) && i <= 3) assert.equal(top, ribbon);
                // The outermost part of the path must remain exposed too.
                if (ribbon != null && j < -1)
                  assert.equal(
                    top,
                    ribbon,
                    JSON.stringify({ i, j, walk, top, ribbon }),
                  );
                bottom = Math.min(bottom, top);
              }
              assert.ok(
                walk > 6 && road > 6 && bottom > Math.min(walk, road) - 0.4,
                JSON.stringify({ j, walk, road, bottom }),
              );
            }
          },
          { sharedHeight: through },
        );
      },
    );
}
