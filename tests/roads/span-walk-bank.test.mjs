import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { localSurfaces } from "../../scripts/roads/branch-contact.mjs";

// Begin on the walking graph 65 m before the island abutment. A route
// snapped to the carriageway instead never exercised the parallel gap.
const island = {
  name: "古宇利島",
  lon: 128.02174224084013,
  lat: 26.695153731809413,
};
const south = { name: "屋我地島", lon: 128.01252, lat: 26.678202 };
for (const rev of [false, true])
  test(
    "古宇利島の独立歩道から車道まで路肩の下が開かない " + (rev ? "復" : "往"),
    async () => {
      const c = {
        id: "kouri-island-approach",
        area: 0,
        mode: "walk",
        metres: rev ? 2060 : 27,
        from: rev ? south : island,
        to: rev ? island : south,
      };
      await inspectCourse(
        c,
        async (ctx) => {
          const { at, length, g, update } = ctx;
          const sign = rev ? -1 : 1;
          const m = (d) => (rev ? length - d : d);
          for (const focus of [27, 61, 27]) {
            await update(m(focus) / length);
            const { p, ground, branches, details, route, visible, base } =
              localSurfaces(ctx, m(focus), 68);
            let count = 0,
              deep = 0,
              under = 0,
              max = 0,
              road = 0;
            for (let d = 22; d <= 55; d += 0.5) {
              const t = m(d) / length,
                q = at(t),
                dir = at(t + 0.5 / length)
                  .sub(at(t - 0.5 / length))
                  .normalize();
              const y = g.userData.deck(t) * 69;
              for (let r = 1.125; r <= 6.5; r += 0.125) {
                const x = (q.x - p.x) * 69 + sign * r * dir.z,
                  z = (q.z - p.z) * 69 - sign * r * dir.x;
                const asphalt = branches(x, z),
                  cover = details(x, z),
                  soil = ground(x, z);
                if (r < 3) {
                  const h = Math.max(
                    asphalt ?? -Infinity,
                    cover ?? -Infinity,
                    route(x, z, visible) ?? -Infinity,
                    soil,
                  );
                  max = Math.max(max, y - h);
                  if (y - h > 0.43) deep++;
                  count++;
                }
                if (r >= 4 && asphalt != null) {
                  if (base(x, z, asphalt, soil) > 0.22) under++;
                  road++;
                }
              }
            }
            assert.ok(
              count > 990 && road > 1200 && !deep && !under,
              JSON.stringify({ focus, count, road, deep, under, max }),
            );
          }
        },
        { sharedHeight: rev },
      );
    },
  );
