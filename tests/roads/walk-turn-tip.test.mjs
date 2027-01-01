import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { localSurfaces } from "../../scripts/roads/branch-contact.mjs";
import { bearing } from "../../drive/roads/grades.ts";

// The final 1.5 m is aligned with the bridge. Smoothing the visible
// ribbon through the preceding turn rotates its cap by almost 28°.
for (const rev of [false, true])
  test(
    "古宇利の分岐を曲がった先の歩道と桁を切らない " + (rev ? "復" : "往"),
    async () => {
      const a = { lon: 128.012627, lat: 26.678689, name: "分岐側" },
        b = { lon: 128.01280754407145, lat: 26.678696787612317, name: "歩道" };
      const c = {
        id: "turn-landing",
        area: 0,
        mode: "walk",
        metres: 3,
        from: rev ? b : a,
        to: rev ? a : b,
      };
      await inspectCourse(c, async (ctx) => {
        const { g, length, at, update } = ctx;
        const t = (d) => (rev ? d / length : 1 - d / length);
        await update(t(2));
        const joint = bearing(g, rev ? 0 : g.attributes.position.count / 2 - 1);
        assert.ok(joint?.walkDistance > 7.5 && joint.walkDistance < 7.7);
        const { p, details, route, visible } = localSurfaces(
          ctx,
          t(2) * length,
          15,
        );
        const tip = at(t(0)),
          v = tip
            .clone()
            .sub(at(t(0.5)))
            .normalize();
        for (const h of [-0.27, 0, 0.27]) {
          let last;
          for (let i = -4; i <= 69; i++) {
            const d = i / 8;
            const x = (tip.x - p.x) * 69 + v.x * d + v.z * h,
              z = (tip.z - p.z) * 69 + v.z * d - v.x * h;
            const upper = Math.max(
              details(x, z) ?? -Infinity,
              route(x, z, visible) ?? -Infinity,
            );
            assert.ok(
              upper > 6.7 && upper < 7.2,
              JSON.stringify({ h, d, upper }),
            );
            if (last != null) assert.ok(Math.abs(upper - last) < 0.04);
            last = upper;
          }
        }
      });
    },
  );
