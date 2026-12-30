import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { levelAt } from "../../drive/roads/spans.ts";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { bridgeRoutes } from "../../scripts/roads/bridge-routes.mjs";
const [, , , records] = JSON.parse(
  gunzipSync(readFileSync("public/roads/b2/3503-1737.bin")),
);
const bridge = records.find((s) => s.way === 481271028);

test("浜比嘉側のA2から平安座側のA1へ、県図の支間と標高を同じ向きに読む", () => {
  // The source way heads north, opposite the bearing table in pp.31–32.
  assert.ok(bridge.line[0][1] > bridge.line.at(-1)[1]);
  assert.deepEqual(bridge.section, [6, 0.5, 0.75, 2.5, 0]);
  const stops = bridge.supports.map((_, i) =>
    bridge.supports.slice(0, i + 1).reduce((a, b) => a + b, 0),
  );
  // Expansion joints at P13/P10, west pavement bays at P12/P11.
  assert.deepEqual(
    stops.slice(6, 10).map((n) => Math.round(n * 10)),
    [2884, 3432, 4332, 4880],
  );
  assert.equal(levelAt(bridge, 0), 6.137);
  assert.equal(levelAt(bridge, 900), 5.087);
  assert.ok(levelAt(bridge, 388.2) > levelAt(bridge, 511.8) + 1.5);
});

for (const c of bridgeRoutes().filter(
  (c) => c.way === bridge.way && c.reverse === (c.mode === "walk"),
)) {
  test(c.id + " の航路上で路面が最も高くなり、西側の歩道を保つ", async () => {
    await inspectCourse(c, async (ctx) => {
      const { g, length } = ctx;
      const { position: p, vergeM: v } = g.attributes;
      const last = p.count - 2;
      for (const t of [0, 0.5, 1, 0.5]) {
        await ctx.update(t);
        let best = -Infinity,
          m = 0;
        for (let k = 0; k <= last; k += 2) {
          const y = p.getY(k) * 69;
          if (y > best) {
            best = y;
            m = (c.reverse ? 1 - k / last : k / last) * 900;
          }
        }
        assert.ok(Math.abs(m - 388.2) < 3, JSON.stringify({ m, best, length }));
        const k = 2 * Math.round(last / 4);
        // vergeM stores right then left, relative to this traversal.
        assert.equal(v.getX(k), c.reverse ? 3 : 0.75);
        assert.equal(v.getY(k), c.reverse ? 0.75 : 3);
        if (c.mode === "walk")
          assert.ok(
            Math.abs(
              g.attributes.offsetM.getX(k) - (c.reverse ? -4.75 : 4.75),
            ) < 0.01,
          );
      }
    });
  });
}
