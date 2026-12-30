import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { localSurfaces } from "../../scripts/roads/branch-contact.mjs";

// The separate walk is raised by the kerb. The active terrain cut alone
// can leave the island floor above the recessed neighbouring asphalt.
test("瀬底島の歩道から隣の車道を見た時、橋端から島まで地表が舗装を貫かない", async () => {
  const a = { name: "本部側", lon: 127.88131535, lat: 26.64964024 };
  const b = { name: "瀬底側", lon: 127.87171304, lat: 26.6479909 };
  const span = JSON.parse(
    gunzipSync(readFileSync("public/roads/b2/3502-1733.bin")),
  )[3].find((s) => s.way === 416330687);
  const [[x, z], [u, v]] = span.line;
  const len = Math.hypot(u - x, v - z),
    dx = (u - x) / len,
    dz = (v - z) / len;
  for (const rev of [false, true]) {
    const metres = rev ? 165 : 901;
    await inspectCourse(
      {
        id: "sesoko-view",
        mode: "walk",
        area: 0,
        from: rev ? b : a,
        to: rev ? a : b,
        metres,
      },
      (ctx) => {
        const { p, ground, branches, details } = localSurfaces(ctx, metres, 24);
        const X = (u / 128 - p.x) * 69,
          Z = (v / 128 - p.z) * 69;
        let samples = 0,
          high = -Infinity,
          gap = 0;
        for (let d = -2; d <= 12; d += 0.25)
          for (let r = -2.5; r <= 2.5; r += 0.25) {
            const x = X + dx * d + dz * r,
              z = Z + dz * d - dx * r;
            const y = branches(x, z);
            if (y == null) continue;
            const soil = ground(x, z);
            high = Math.max(high, soil - y);
            gap = Math.max(gap, y - Math.max(soil, details(x, z) ?? -Infinity));
            samples++;
          }
        assert.ok(
          samples > 1150 && high < -0.01 && gap < 0.18,
          JSON.stringify({ rev, samples, high, gap }),
        );
      },
      { sharedHeight: rev },
    );
  }
});
