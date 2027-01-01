import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { localSurfaces } from "../../scripts/roads/branch-contact.mjs";

// The independent sidewalk ends 73 cm earlier than the registered
// slab on this side. A dry endpoint can already be next to its rail.
for (const rev of [false, true]) {
  test(
    "来間大橋の桁内で終わる地上歩道でも高欄を避ける " + (rev ? "復" : "往"),
    async () => {
      const a = {
          lon: 125.25734690192076,
          lat: 24.72115278708629,
          name: "橋端",
        },
        b = { lon: 125.256890048993, lat: 24.720954860875686, name: "歩道" };
      const c = {
        id: "rail-tip",
        area: 2,
        mode: "walk",
        metres: 3,
        from: rev ? b : a,
        to: rev ? a : b,
      };
      await inspectCourse(c, async (ctx) => {
        const { at, length, g, update, size } = ctx;
        const look = 0.095 / size;
        const t = (d) => (rev ? 1 - d / length : d / length);
        for (const focus of [3, 37, 3]) {
          await update(t(focus));
          assert.equal(g.userData.bridgeCount, 0);
          const { p, route, details, visible } = localSurfaces(
            ctx,
            t(3) * length,
            12,
          );
          const off = g.attributes.offsetM;
          for (let j = 1; j <= 80; j++) {
            const u = j / 40;
            const q = at(t(u)),
              dir = at(t(u) + look)
                .sub(at(t(u) - 0.55 * look))
                .normalize()
                .multiplyScalar(rev ? -1 : 1);
            const i = t(u) * (off.count / 2 - 1),
              k = Math.floor(i);
            const shift =
              (off.getX(2 * k) +
                (off.getX(2 * k + 2) - off.getX(2 * k)) * (i - k)) *
              (rev ? -1 : 1);
            for (const h of [-0.27, 0, 0.27]) {
              const x = (q.x - p.x) * 69 + dir.z * (shift + h);
              const z = (q.z - p.z) * 69 - dir.x * (shift + h);
              const top = details(x, z),
                road = route(x, z, visible);
              assert.ok(
                road > 13.7 && road < 14.1,
                JSON.stringify({ u, h, shift, top, road, focus }),
              );
              assert.ok(
                !Number.isFinite(top) || top < road - 0.001,
                JSON.stringify({ u, h, shift, top, road }),
              );
            }
          }
        }
      });
    },
  );
}
