import assert from "node:assert/strict";
import { test } from "node:test";
import { bridgeWalks } from "../../scripts/roads/bridge-walks.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { localSurfaces } from "../../scripts/roads/branch-contact.mjs";
import { coord, plan, pathAt } from "../../scripts/roads/courses.mjs";
import { bearing } from "../../drive/roads/grades.ts";

test("平安座海中大橋の手前24mを越えた短い歩行でも橋台の壁が正面に出ない", async () => {
  const full = bridgeWalks().find((c) => c.id === "outer-coast1196396535");
  const { route } = plan(full);
  const { at } = pathAt(route);
  const pin = (m) => ({ ...coord(at(m / route.length)), name: "海中道路" });
  const partial = {
    ...full,
    id: "approach-long",
    from: pin(12.49),
    to: pin(42.45),
  };
  await inspectCourse(full, async (road) => {
    await road.update(42.45 / route.length);
    const goal = road.g.userData.deck(42.45 / route.length) * 69;
    await inspectCourse({ ...partial, metres: 26.9583 }, async (ctx) => {
      const { g, length } = ctx;
      assert.ok(Math.abs(length - 29.95832) < 0.01);
      const level = g.userData.deck(1) * 69;
      assert.ok(Math.abs(level - goal) < 0.35, JSON.stringify({ level, goal }));
      assert.equal(g.userData.bridgeCount ?? 0, 0);
      const anchor = bearing(g, g.attributes.position.count / 2 - 1);
      assert.ok(anchor?.path && anchor.walkDistance > 24);
      const {
        p,
        route: guide,
        visible,
        details,
        branches,
        ground,
      } = localSurfaces(ctx, length - 3, 37);
      for (const h of [-0.30312, 0, 0.30312]) {
        let last;
        for (let i = -24; i <= 216; i++) {
          const t = (42.45 + i / 8) / route.length,
            q = at(t);
          const d = at(t + 1.56 / route.length)
            .sub(at(t - 1.56 / route.length))
            .normalize();
          const x = (q.x - p.x) * 69 + d.z * h,
            z = (q.z - p.z) * 69 - d.x * h;
          const ribbon = guide(x, z, visible);
          const top = Math.max(
            details(x, z) ?? -Infinity,
            branches(x, z) ?? -Infinity,
            ground(x, z),
            ribbon ?? -Infinity,
          );
          if (i < 0) assert.equal(top, ribbon);
          assert.ok(
            Math.abs(top - road.g.userData.deck(t) * 69) < 0.35,
            JSON.stringify({ h, i, top }),
          );
          if (last != null)
            assert.ok(
              Math.abs(top - last) < 0.1,
              JSON.stringify({ h, i, top, last }),
            );
          last = top;
        }
      }
    });
  });
});

// Stations on the original walking graph, 40–48 m off the
// abutments. Keep the two negative controls on the land profile.
for (const [way, m, other, distance, name] of [
  [1135091056, 1795.96, 1812.778, 40, "来間大橋の上り坂"],
  [1135091056, 1803.85, 1814.328, 47.85, "来間大橋のカーブ"],
  [1196396535, 26.57, 9.15, 40, "平安座海中大橋の路肩"],
  [1137988004, 24.33, 6.916, 0, "瀬底大橋の高い丘"],
  [1060260551, 29.41, 12.406, 0, "古宇利大橋の分岐先"],
]) {
  test(name + "で手前の歩行と通過時を照合", async () => {
    const full = bridgeWalks().find(
      (c) =>
        c.id.startsWith("outer-") && !c.id.endsWith("-rev") && c.way === way,
    );
    const { route } = plan(full);
    const { at } = pathAt(route);
    const pin = (h) => ({ ...coord(at(h / route.length)), name });
    const c = { ...full, from: pin(other), to: pin(m) };
    const metres = plan(c).route.length - 3;
    await inspectCourse({ ...c, metres }, async (ctx) => {
      const { g } = ctx;
      const tip = bearing(g, g.attributes.position.count / 2 - 1);
      assert.equal(g.userData.bridgeCount ?? 0, 0);
      if (!distance) {
        assert.equal(tip, undefined);
        assert.equal(g.userData.deck(1), g.userData.initialDeck(1));
        return;
      }
      assert.ok(tip?.path && Math.abs(tip.walkDistance - distance) < 0.025);
      await inspectCourse({ ...full, metres: m }, async (through) => {
        const level = g.userData.deck(1) * 69,
          goal = through.g.userData.deck(m / route.length) * 69;
        assert.ok(
          Math.abs(level - goal) < 0.35,
          JSON.stringify({ level, goal }),
        );
      });
      if (way !== 1196396535) return;
      // At standing height the two sides differ by nearly 2 m. The
      // surface must meet the lower one without cutting either one.
      const {
        p,
        route: guide,
        visible,
        details,
        branches,
        ground,
      } = localSurfaces(ctx, metres, 18);
      for (let j = -11; j <= 12; j++) {
        const u = (m + j / 4) / route.length,
          q = at(u);
        const d = at(u + 0.4 / route.length)
          .sub(at(u - 0.4 / route.length))
          .normalize();
        let low = Infinity,
          walk,
          road;
        for (let i = 0; i <= 61; i++) {
          const x = 69 * (q.x - p.x) - (d.z * i) / 10,
            z = 69 * (q.z - p.z) + (d.x * i) / 10;
          const r = guide(x, z, visible),
            b = branches(x, z);
          const y = Math.max(
            ground(x, z),
            r ?? -Infinity,
            b ?? -Infinity,
            details(x, z) ?? -Infinity,
          );
          if (!i) walk = y;
          if (b != null) {
            assert.equal(y, b);
            road = y;
            break;
          }
          if (j < 0 && i <= 3) assert.equal(y, r);
          low = Math.min(low, y);
        }
        assert.ok(
          walk > 5 && road > 7 && low > Math.min(walk, road) - 0.45,
          JSON.stringify({ j, walk, road, low }),
        );
      }
    });
  });
}
