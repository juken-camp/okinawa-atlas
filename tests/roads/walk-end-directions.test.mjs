import assert from "node:assert/strict";
import { test } from "node:test";
import { plan, pathAt } from "../../scripts/roads/courses.mjs";
import { roadGeometry } from "../../drive/roads/ribbon.ts";
import { winding } from "../../scripts/roads/model.mjs";

// The endpoint lies beside the Kurima abutment. Nearby paths have a
// slight bend, so the two playback tangents need not coincide.
const tips = [
  [125.25734409863026, 24.721150784735894],
  [125.25734939373456, 24.7211545669533],
  [125.25734997775345, 24.72115498410961],
  [125.25735455650414, 24.721158061708156],
];
for (const rev of [false, true])
  test(
    "小さな屈曲の両端で新旧の歩行方向に65cmずつを保つ " + (rev ? "復" : "往"),
    () => {
      for (const [lon, lat] of tips) {
        const a = { lon, lat, name: "橋端" },
          b = { lon: 125.256890048993, lat: 24.720954860875686, name: "歩道" };
        const { route } = plan({
          id: "walk-turn-cap",
          area: 2,
          mode: "walk",
          from: rev ? b : a,
          to: rev ? a : b,
        });
        const { at, size } = pathAt(route),
          g = roadGeometry(at, route.length, true, () => 0.1);
        const p = g.attributes.position,
          i = rev ? p.count - 2 : 0,
          t = +rev;
        const x = p.getX(i),
          z = p.getZ(i),
          u = p.getX(i + 1),
          v = p.getZ(i + 1);
        const q = at(t),
          normalX = (rev ? 1 : -1) * (z - v),
          normalZ = (rev ? 1 : -1) * (u - x);
        const length = Math.hypot(normalX, normalZ);
        const reach = 1.56 / route.length;
        const old = 0.095 / size;
        const wind = winding(g);
        assert.equal(wind.flipped + wind.flat, 0);
        assert.ok(Math.hypot(x + u - 2 * q.x, z + v - 2 * q.z) * 34.5 < 0.02);
        for (const dir of [
          at(t + old)
            .sub(at(t - 0.55 * old))
            .normalize(),
          at(t + reach)
            .sub(at(t - reach))
            .normalize(),
        ]) {
          for (const h of [-0.65, 0.65]) {
            const distance =
              (((x - q.x - (dir.z * h) / 69) * normalX +
                (z - q.z + (dir.x * h) / 69) * normalZ) *
                69) /
              length;
            assert.ok(
              distance >= -1e-8,
              JSON.stringify({ lon, lat, h, distance }),
            );
          }
        }
        g.dispose();
      }
    },
  );
