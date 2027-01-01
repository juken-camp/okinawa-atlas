import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Vector3 } from "three";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { localSurfaces } from "../../scripts/roads/branch-contact.mjs";
import { footway } from "../../drive/roads/span-footways.ts";
import { roadGeometry } from "../../drive/roads/ribbon.ts";
import { fitGrades } from "../../drive/roads/grades.ts";

// The journey includes the landward link, but only ~5.5 m of bridge.
const a = { name: "本部町", lon: 127.88097895605375, lat: 26.650084357466053 };
const b = { name: "瀬底大橋", lon: 127.8804974855812, lat: 26.65035435783702 };
for (const rev of [false, true])
  test(
    "瀬底大橋の最初の5.5 mだけを使う場合も歩道上に発着する " +
      (rev ? "復" : "往"),
    async () => {
      const c = {
        id: "partial-end",
        area: 0,
        mode: "walk",
        metres: rev ? 2 : 66,
        from: rev ? b : a,
        to: rev ? a : b,
      };
      await inspectCourse(
        c,
        async (ctx) => {
          const { g, length, at, update } = ctx;
          assert.ok(g.userData.bridgeCount >= 3);
          for (const focus of [c.metres, 35, c.metres]) {
            await update(focus / length);
            const { p, details, route, visible } = localSurfaces(
              ctx,
              rev ? 2 : length - 2,
              15,
            );
            const end = rev ? 0 : 1;
            assert.ok(Math.abs(g.userData.deck(end) * 69 - 7.989) < 0.04);
            for (let u = 0.125; u < 5.5; u += 0.125) {
              const t = rev ? u / length : 1 - u / length,
                q = at(t);
              const x = (q.x - p.x) * 69,
                z = (q.z - p.z) * 69;
              const h = route(x, z, visible) - details(x, z);
              assert.ok(h > 0.001 && h < 0.048, String(h));
            }
          }
        },
        { sharedHeight: rev },
      );
    },
  );
const span = JSON.parse(
  gunzipSync(readFileSync("public/roads/b2/3502-1733.bin")),
)[3].find((s) => s.way === 416330687);
test("歩道の橋端だけで位置と向きを照合し、途中の接触や横断は拾わない", () => {
  const [[x, z], [u, v]] = footway(span).line;
  const start = new Vector3(x / 128, 0, z / 128);
  const d = new Vector3(u - x, 0, v - z).normalize(),
    e = new Vector3(d.z, 0, -d.x);
  for (const [goal, offset, turn, walking, want] of [
    [0.8, 0, 0, true, true],
    [0.8, 0.12, 0, true, false],
    [0.8, 0, 1, true, false],
    [0.8, 0, 0, false, false],
    [5.5, 0, 0, true, true],
    [5.5, 0.27, 0, true, false],
    [5.5, 0, 0, false, false],
    [300, 0, 1, true, false],
    [-0.1, 0, 0, true, false],
  ]) {
    for (const rev of [false, true]) {
      const at = (t) => {
        const back = (rev ? t : 1 - t) * 25;
        return start
          .clone()
          .addScaledVector(d, (goal - back) / 69)
          .addScaledVector(e, (offset + turn * Math.max(0, back - 1)) / 69);
      };
      const g = roadGeometry(at, 25, walking, () => 0);
      fitGrades(g, 25, [span]);
      assert.equal(
        !!g.userData.bridgeCount,
        want,
        JSON.stringify({ goal, offset, turn, rev, walking }),
      );
      for (let j = 0; j <= 20; j++)
        assert.ok(Number.isFinite(g.userData.deck(j / 20)));
      g.dispose();
    }
  }
});
