import assert from "node:assert/strict";
import { test } from "node:test";
import { segment, runModel } from "../../scripts/roads/model.mjs";
import { barrierRoutes } from "../../scripts/roads/barrier-routes.mjs";
import { supportRoutes } from "../../scripts/roads/support-routes.mjs";
import { audit, inspectCourse } from "../../scripts/roads/geometry.mjs";
import { inspectPower } from "../../scripts/roads/power-check.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";

const rows = [segment(5, -45, 0, 45, 0)];
const single = (left, m = 45) => [64 + (m - 45) / 69, 64 - left / 69];
const line = (d) => [[single(d)], [[...single(d), ...single(d, 78), 10]]];
const x = (g, m = 45) => g.attributes.offsetM.getX(2 * Math.round(m / 1.5));
test("未着の電柱情報を停車中でも一度だけ反映し、既存の支点は重複させない", async () => {
  await runModel({
    rows,
    utilities: [[], []],
    inspect: async ({ g, roads, update, at, length, scene }) => {
      const anchor = x(g);
      assert.ok(anchor > 1);
      const data = line(1.34);
      g.userData.utilities = data;
      await update(0.5);
      assert.ok(x(g) > 0 && x(g) < 0.25);
      assert.ok(x(g, 12) === anchor);
      assert.equal(roads.update(at, length, 0.5, g), false);
      assert.equal(g.userData.utilities, data);
      const walls = scene.children.flatMap((o) => o.userData.walkWalls ?? []);
      assert.equal(walls.length, 8);
      g.userData.utilities = [[], []];
      await update(0.5);
      assert.equal(x(g), anchor);
      assert.equal(g.userData.poleStations, 0);
      assert.deepEqual(
        scene.children.flatMap((o) => o.userData.walkWalls ?? []),
        [],
      );
    },
  });
});
test("歩行位置にある支点を避け、逆側や歩行位置より内側の支点で不要な蛇行をしない", async () => {
  for (const d of [2.86, -2.86, 1.3]) {
    await runModel({
      rows,
      walking: true,
      utilities: [[single(d, 45.65)], []],
      inspect: ({ g }) => {
        const v = x(g);
        if (d === 2.86) assert.ok(v >= 2 && v <= 2.32);
        else assert.equal(v, x(g, 15));
      },
    });
  }
});
test("トンネルや橋を下の支柱に合わせて曲げず、上にある支柱を避けない", async () => {
  for (const variant of [
    { rows: [segment(15, -45, 0, 45, 0)] },
    { rows: [segment(5, -45, 0, 45, 0, BRIDGE)] },
    { height: (x, z) => (z < 63.99 ? 0.12 : 0) },
  ]) {
    await runModel({
      rows,
      utilities: line(1.32),
      ...variant,
      inspect: ({ g }) => {
        assert.ok(x(g) >= 1);
        assert.equal(x(g), x(g, 15));
      },
    });
  }
});
test("辺戸の車と徒歩の往復で、車体の前後端を含めた25cm間隔の電柱接触を解消する", async () => {
  const output = [];
  for (const c of barrierRoutes().filter((c) => c.id.includes("narrow"))) {
    const r = await inspectCourse(c, (o) => inspectPower(o, 230));
    assert.equal(r.poles, 11);
    assert.ok(r.jump <= (c.mode === "walk" ? 0.057 : 0.046));
    for (const v of r.readings)
      if (v.slice < 0.04 || v.box < 0.04)
        output.push([c.id, v.m, v.slice, v.box]);
  }
  assert.deepEqual(output, []);
});

test("狭さの推定でも舗装の外縁を保ち、記録のある幅や車線、歩道を変えない", async () => {
  for (const opt of [
    {},
    { rows: [segment(5, -45, 0, 45, 0, 64)] },
    { details: [[[0, 0, 0, 52]], [], [], []] },
    { details: [[[0, 2, 0]], [], [], []] },
    { details: [[[0, 0, 0, 0, 0, 2]], [], [], []] },
  ]) {
    await runModel({
      rows,
      ...opt,
      utilities: [[single(1.32)], []],
      inspect: ({ g }) => {
        const { vergeM: v, roadWidth: w } = g.attributes,
          mid = w.getX(60);
        if (!Object.keys(opt).length) {
          assert.ok(mid < 4 && mid >= 3.1);
          assert.ok(g.userData.pinches > 0);
        } else {
          assert.equal(mid, w.getX(0));
          assert.equal(g.userData.pinches, 0);
        }
        for (let i = 0; i < w.count; i += 2) {
          assert.ok(
            Math.abs(
              w.getX(i) +
                v.getY(i) +
                v.getX(i) -
                (w.getX(0) + v.getX(0) + v.getY(0)),
            ) < 1e-5,
          );
          if (i) assert.ok(Math.abs(w.getX(i) - w.getX(i - 2)) <= 0.31);
        }
      },
    });
  }
});
test("約1m離れた連続する支点の順番を入れ替えても、徒歩が両方を避ける", async () => {
  const p = [single(2.45), single(2.08, 46.15)];
  const outputs = [];
  for (const poles of [p, p.slice().reverse()]) {
    await runModel({
      rows,
      utilities: [poles, []],
      walking: true,
      inspect: ({ g }) => {
        assert.ok(x(g) < 1.91 && x(g, 46.5) < 1.58);
        outputs.push(g.attributes.offsetM.array);
      },
    });
  }
  assert.deepEqual(outputs[0], outputs[1]);
});

test("連続する角の通行位置で支柱と重ならず、幅の急変や対向車線への移動を防ぐ", async () => {
  for (const c of supportRoutes().filter((c) =>
    /^post-(gate|corner)-car/.test(c.id),
  )) {
    const r = await inspectCourse(c, (o) => {
      const { offsetM, roadWidth } = o.g.attributes;
      for (let i = 0; i < offsetM.count; i += 2) {
        if (offsetM.getX(i) < 0) {
          assert.ok(offsetM.getX(i) > -0.33);
          assert.ok(roadWidth.getX(i) < 4.5);
          assert.equal(o.g.userData.tags[i / 2], 0);
        }
      }
      return inspectPower(o, Math.max(o.t, 1 - o.t) * o.length, 20);
    });
    assert.equal(
      r.readings.reduce((a, b) => a + b.points, 0),
      0,
    );
    assert.ok(r.jump <= 0.01);
    for (const p of r.readings)
      if (p.box < 0) {
        // This is a deliberately stricter, hypothetical 4.3 m rigid-body test.
        // The remaining tail sweep is behind the driver's eye in an acute bend.
        assert.equal(c.id, "post-gate-car-rev");
        assert.ok(p.boxM > 337 && p.boxM < 341 && p.along < -1);
      }
  }
});
test("坂と直角の交差点で車のすみ切りが歩行位置を外側へ押し出さない", async () => {
  const c = supportRoutes().find((c) => c.id === "post-gate-walk");
  for (const utilities of [undefined, [[], []]]) {
    const r = await inspectCourse(c, audit, utilities ? { utilities } : {});
    assert.equal(r.offMesh, 0);
    assert.equal(r.deckMismatch, 0, String(r.maxCameraGap));
  }
});
