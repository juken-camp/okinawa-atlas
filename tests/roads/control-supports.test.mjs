import { test } from "node:test";
import assert from "node:assert/strict";
import { controlRoutes } from "../../scripts/roads/courses.mjs";
import { controlGaps } from "../../scripts/roads/control-gaps.mjs";
import { controlSupports } from "../../drive/roads/control-supports.ts";
import { LIT, SIDEWALK } from "../../drive/street-profile.ts";
import { testPath } from "../../scripts/roads/model.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";

for (const [id, metre, kind] of [
  ["shuri", 1190, -1],
  ["shuri", 976, -2],
  ["nago-rev", 784, -1],
  ["ishigaki-foot", 182, -1],
  ["route58-foot", 1644, -1],
  ["shuri-rev", 660, -1],
])
  test(`${id} ${metre}m 信号柱・標識柱の足元を避け、離隔と横移動率を保つ`, async () => {
    const course = controlRoutes().find((c) => c.id === id);
    await inspectCourse(course, async (ctx) => {
      await ctx.update(metre / ctx.length);
      const points = controlGaps(ctx, Math.max(0, metre - 125), metre + 180);
      const focus = points.find((p) => p.m === metre);
      assert.equal(focus?.control, kind);
      assert.ok(points.length);
      for (const p of points) {
        assert.ok(Math.min(p.nearest, p.current) >= 0.5, JSON.stringify(p));
        assert.ok(p.rate <= 0.225, JSON.stringify(p));
        const walls = ctx.g.userData.poleWalls;
        assert.ok(
          walls.some(
            (x, i) =>
              i % 4 === 0 &&
              Math.hypot(x * 69 - p.x, walls[i + 1] * 69 - p.z) < 0.001,
          ),
          JSON.stringify(p),
        );
      }
    });
  });

test("狭い無灯火路、坑内、交差点の開口の横断標識、端の接線なしは散策用の壁を作らない", () => {
  const examples = [
    [4.49, 0, 3, -1, false, false],
    [4.49, LIT, 3, -1, false, true],
    [2.6, SIDEWALK, 3, -1, false, false], // legacy width is stored in a float
    [2.61, SIDEWALK, 3, -1, false, true],
    [7, LIT, 15, -1, false, false],
    [7, 0, 7, -2, true, false],
    [7, 0, 7, -1, true, true],
    [7, 0, 7, -2, false, true],
  ];
  for (const [width, bits, kind, control, open, visible] of examples) {
    const n = 60,
      step = 1.5;
    const samples = Array.from({ length: n + 1 }, (_, index) => ({
      index,
      m: index * step,
      width,
      bits,
      offset: width * 0.5 + 1.56,
      link: { kind },
    }));
    const g = {
      attributes: { roadWidth: { count: (n + 1) * 2 } },
      userData: { walk: false, poleWalls: [], look: 1 / 90 },
    };
    const slot = 23;
    const before = structuredClone(samples);
    controlSupports(
      samples,
      g,
      testPath,
      90,
      46,
      new Map([
        [slot, control],
        [45, -1],
      ]),
      new Set(open ? [slot * 3 + 1] : []),
      () => 0,
    );
    assert.deepEqual(samples, before);
    assert.equal(
      g.userData.poleWalls.length,
      visible ? 4 : 0,
      JSON.stringify({ width, bits, kind, control, open }),
    );
    if (visible) {
      const [x, z, X, Z] = g.userData.poleWalls;
      assert.equal(x, X);
      assert.equal(z, Z);
      assert.ok(
        Math.abs((64 - z) * 69 - width / 2 - (control === -1 ? 1.56 : 1.44)) <
          1e-5,
      );
    }
  }
});

test("支柱より外側を安全に通れる歩道と反対側では歩行位置を動かさない", () => {
  const n = 60,
    step = 1.5;
  for (const offset of [5.8, -5.06, 4.2, 5.06]) {
    const samples = Array.from({ length: n + 1 }, (_, index) => ({
      index,
      m: index * step,
      width: 7,
      bits: 0,
      offset,
      link: { kind: 7 },
    }));
    const g = {
      attributes: { roadWidth: { count: (n + 1) * 2 } },
      userData: { walk: true, poleWalls: [], poleStations: 0, look: 1 / 90 },
    };
    const before = structuredClone(samples);
    controlSupports(
      samples,
      g,
      testPath,
      90,
      46,
      new Map([[23, -1]]),
      new Set(),
      () => 0,
    );
    if (offset === 5.06) {
      assert.ok(samples[31].offset <= 4.471);
      assert.ok(samples.every((s) => s.offset >= 4.46));
      assert.ok(g.userData.poleStations > 0);
      assert.equal(samples[0].offset, offset);
    } else assert.deepEqual(samples, before);
  }
});
