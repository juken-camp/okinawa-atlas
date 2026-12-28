import { test } from "node:test";
import assert from "node:assert/strict";
import { tunnelRoutes } from "../../scripts/roads/tunnel-routes.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";

const route = (name) => tunnelRoutes().find((c) => c.id === "pass-" + name);
for (const [key, sign] of [
  ["omoto", 1],
  ["ginama", -1],
  ["takuji", -1],
  ["shikina-e", -1],
  ["okita", 0],
]) {
  test(
    key + " の坑内で地表の山を登らず、縦断は途中のシークで変わらない",
    async () => {
      const c = route(key + "-car");
      await inspectCourse(c, async ({ g, length, update }) => {
        const p = g.attributes.position,
          { under, deck } = g.userData;
        const n = p.count / 2 - 1;
        const initial = p.array.slice();
        for (const f of [1, 0, 0.46]) await update(f);
        const l = under.indexOf(1),
          r = under.lastIndexOf(1);
        assert.ok(((r - l) * length) / n > c.structure * 0.95);
        const a = p.getY(2 * l) * 69,
          b = p.getY(2 * r) * 69;
        let grade = 0,
          chord = 0;
        for (let i = l; i <= r; i++) {
          assert.equal(under[i], 1);
          const k = 2 * i;
          assert.equal(p.getY(k), p.getY(k + 1));
          assert.ok(Math.abs(p.getY(k) - deck(i / n)) < 1e-6);
          assert.equal(p.getY(k), initial[k * 3 + 1]);
          if (i > l)
            grade = Math.max(
              grade,
              (69 * Math.abs(p.getY(k) - p.getY(k - 2)) * n) / length,
            );
          chord = Math.max(
            chord,
            Math.abs(p.getY(k) * 69 - a - ((b - a) * (i - l)) / (r - l)),
          );
        }
        assert.ok(grade < 0.078, JSON.stringify({ grade, chord }));
        assert.ok(chord < 1.5, JSON.stringify({ grade, chord }));
        if (sign) assert.equal(Math.sign(b - a), sign);
        assert.ok(g.userData.boreFit?.filter(Boolean).length >= (r - l) * 0.97);
      });
    },
  );
}
for (const reverse of [false, true])
  test(
    "歩行位置が坑口の側壁に入らず、右左の同じ側を通る " + reverse,
    async () => {
      const c = route("uka-walk" + (reverse ? "-rev" : ""));
      await inspectCourse(c, ({ g }) => {
        const { roadWidth, offsetM } = g.attributes;
        const { under } = g.userData;
        let room = 2,
          delta = 0;
        for (let i = 0; i < under.length; i++)
          if (under[i]) {
            const w = roadWidth.getX(i * 2),
              d = offsetM.getX(i * 2);
            assert.equal(Math.sign(d), reverse ? 1 : -1);
            assert.ok(Math.abs(d) > w * 0.5 - 0.05);
            room = Math.min(room, w * 0.5 + 0.68 - Math.abs(d));
            delta = Math.max(delta, Math.abs(d - offsetM.getX(2 * i + 2)));
          }
        assert.ok(room >= 0.48, JSON.stringify({ room, delta }));
        assert.ok(delta < 0.28, JSON.stringify({ room, delta }));
      });
    },
  );

test("t1 が欠けても元の坑道と標高・探索結果を使う", async () => {
  await inspectCourse(
    route("takuji-car"),
    ({ g }) => {
      const p = g.attributes.position;
      assert.ok(g.userData.under.includes(1));
      assert.ok(!g.userData.boreFit?.some(Boolean));
      for (let i = 0; i < p.count / 2; i++)
        assert.ok(
          Math.abs(
            g.userData.initialDeck(i / (p.count / 2 - 1)) - p.getY(2 * i),
          ) < 1e-6,
        );
    },
    { offline: ["roads/t1/"] },
  );
});

test("於茂登の短い進入路で縦断補正をいきなり14.5%に戻さない", async () => {
  await inspectCourse(route("omoto-car"), ({ g, length }) => {
    const { under, deck } = g.userData;
    const n = under.length - 1;
    let grade = 0;
    for (let i = 1; i <= n; i++)
      if (!under[i])
        grade = Math.max(
          grade,
          (Math.abs(deck(i / n) - deck((i - 1) / n)) * 69 * n) / length,
        );
    assert.ok(grade < 0.105, JSON.stringify({ grade }));
  });
});
for (const key of ["umisora-s", "umisora-n"])
  test(
    key + " の両側で海面下へ下り、途中で車道が水面を突き抜けない",
    async () => {
      await inspectCourse(route(key + "-car"), ({ g }) => {
        const { under, deck } = g.userData;
        const n = under.length - 1;
        const y = (m) => deck(m / n) * 69;
        const a = under.indexOf(1),
          b = under.lastIndexOf(1);
        assert.ok(y(a) < -2 && y(b) < -2);
        assert.ok(y(a + 45) < y(a) - 1.25 && y(b - 45) < y(b) - 1.25);
        assert.ok(y((a + b) / 2) < Math.min(y(a), y(b)) - 6);
      });
    },
  );

import { throughRoutes } from "../../scripts/roads/tunnel-routes.mjs";
for (const c of throughRoutes().filter((c) => c.id.startsWith("nago-east-")))
  test(c.id + " 連続する坑道間で勾配に折れを作らない", async () => {
    await inspectCourse(c, async ({ g, length, update }) => {
      const { deck } = g.userData,
        n = g.attributes.position.count / 2 - 1;
      for (const f of [0.24, 0.53, 0.81, 0.96, 0]) await update(f);
      let jump = 0,
        grade = 0;
      for (let i = 2; i <= n; i++) {
        const m = (k) =>
          ((deck(k / n) - deck((k - 1) / n)) * 6900 * n) / length;
        jump = Math.max(jump, Math.abs(m(i) - m(i - 1)));
        grade = Math.max(grade, Math.abs(m(i)));
      }
      assert.ok(jump < 1.5, JSON.stringify({ jump, grade }));
      assert.ok(grade < 12.5, JSON.stringify({ jump, grade }));
    });
  });
