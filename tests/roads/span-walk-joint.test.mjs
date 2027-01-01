import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { localSurfaces } from "../../scripts/roads/branch-contact.mjs";

// Changing the destination moves the last station off the bearing.
// The grade has to keep the navigation ribbon over the real deck.
const land = {
  name: "海中道路",
  lon: 127.94070218213074,
  lat: 26.336482829125757,
};
for (const span of [
  { name: "世開橋の途中", lon: 127.93971693600491, lat: 26.33574673550484 },
  {
    name: "世開橋の西端手前",
    lon: 127.93948386347978,
    lat: 26.335572304861415,
  },
])
  for (const rev of [false, true])
    test(
      span.name + "を発着しても取付歩道で案内面を隠さない " + (rev ? "復" : "往"),
      async () => {
        const c = {
          id: "joint-path",
          area: 0,
          mode: "walk",
          metres: rev ? 65 : 64,
          from: rev ? span : land,
          to: rev ? land : span,
        };
        await inspectCourse(
          c,
          async (ctx) => {
            const { at, length, g } = ctx;
            const { p, route, visible, details } = localSurfaces(
              ctx,
              rev ? length - 66 : 66,
              20,
            );
            let low = Infinity,
              high = -Infinity,
              rise = 0;
            for (let d = 65.875; d <= 73; d += 0.125) {
              const t = (rev ? length - d : d) / length,
                q = at(t);
              const dir = at(t + 0.15 / length)
                .sub(at(t - 0.15 / length))
                .normalize();
              rise = Math.max(
                rise,
                Math.abs(
                  g.userData.deck(t) - g.userData.deck(t - 0.5 / length),
                ) * 138,
              );
              for (const offset of [-0.26, 0, 0.26]) {
                const x = (q.x - p.x) * 69 + dir.z * offset,
                  z = (q.z - p.z) * 69 - dir.x * offset;
                const delta = route(x, z, visible) - details(x, z);
                low = Math.min(low, delta);
                high = Math.max(high, delta);
              }
            }
            assert.ok(
              low > 0.001 && high < 0.048 && rise < 0.055,
              JSON.stringify({ low, high, rise }),
            );
          },
          { sharedHeight: rev },
        );
      },
    );
