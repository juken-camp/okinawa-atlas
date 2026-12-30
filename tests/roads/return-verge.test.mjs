import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { courses } from "../../scripts/roads/courses.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import * as turns from "../../drive/roads/fillets.ts";
import { SIDEWALK } from "../../drive/street-profile.ts";

test("石垣の左折で歩道外側の切れ込みを抑え、縁石を保つ", () => {
  const f = fileURLToPath(
    new URL("../../scripts/roads/turn-trace.mjs", import.meta.url),
  );
  const {
    paths: { outer, edge },
  } = JSON.parse(execFileSync(process.execPath, [f], { encoding: "utf8" }));
  assert.equal(outer.count, 625);
  assert.ok(outer.degrees.max < 60, JSON.stringify(outer));
  assert.ok(outer.maxAlong < 0.01 && outer.maxAcross < 0.02);
  assert.ok(edge.maxKerb < 0.016);
});

function notch() {
  const a = {},
    b = {};
  return [-1, 0, 1].map((i) => ({
    x: (i * 0.7) / 69,
    z: (i ? -0.79 : 0) / 69,
    nx: 0,
    nz: -1,
    sideL: i < 0 ? 2 : 0,
    paveL: i < 0 ? 4 : 1,
    left: 0,
    width: 6,
    vergeL: 2,
    fillet: 0.54,
    link: i < 0 ? a : b,
    bits: 0,
  }));
}
test("歩道の有無・側面資料・壁・隣接路・帯幅が制約するときは外に広げない", () => {
  const trial = (patch, wall = 9, arms = []) => {
    const s = notch();
    Object.assign(s[1], patch);
    const before = structuredClone(s);
    turns.easeVerge(
      s,
      1,
      1.5,
      { parallels: () => arms },
      new Float32Array([9, wall, 9]),
    );
    const d = s[1].vergeL - 2;
    s[1].vergeL = 2;
    assert.deepEqual(s, before);
    return d;
  };
  const d = trial({});
  assert.ok(d > 0.2 && d < 0.35);
  for (const patch of [
    { bits: SIDEWALK },
    { sideL: 2 },
    { sideL: 1 },
    { paveL: 4 },
    { walkL: 4.8 },
    { beyondL: 5.2 },
    { narrowed: true },
    { halfStrip: 5.08 },
  ])
    assert.equal(trial(patch), 0);
  assert.equal(trial({}, 5.12), 0);
  assert.equal(trial({}, 9, [[{}, 5.5]]), 0);
  assert.equal(trial({}, 9, [[{}, -5.5]]), d);
});
test("推定区間でだけ舗装色をつなぎ、停止線・車線・側溝と同じ精度で復号する", async () => {
  const c = courses.find((c) => c.id === "ishigaki");
  await inspectCourse(
    { ...c, metres: 159.2 },
    async ({ g, update, length }) => {
      const { markM: m, paving: p, vergeM: v, uv } = g.attributes;
      const read = () => {
        const codes = [];
        for (let k = 2; k < m.count; k += 2) {
          if (uv.getY(k) < 150 || uv.getY(k) > 180) continue;
          const raw = m.getY(k);
          if (raw > -2048) continue;
          const code = -2048 - raw;
          const paint = p.getZ(k) % 4;
          const s = Math.fround(code * 4 + paint);
          assert.equal(s % 4, paint);
          assert.equal(Math.floor(s * 0.25), code);
          assert.equal(m.getY(k + 1), raw);
          assert.ok(m.getX(k) <= -2048 && v.getZ(k) > 0);
          const tone = Math.floor(s / 262144);
          if (tone) codes.push([Math.floor(tone / 8), tone % 8, p.getY(k) % 8]);
        }
        return codes;
      };
      const expected = [
        [7, 6, 1],
        [6, 2, 1],
        [2, 0, 1],
      ];
      assert.deepEqual(read(), expected);
      for (const m of [1200, 182]) await update(m / length);
      assert.deepEqual(read(), expected);
    },
  );
});

test("反対向きでもブロック、別の歩行路、開口にはアスファルト色を延ばさない", () => {
  const shade = (s, k) =>
    Math.max(0, Math.floor((-2048 - turns.returnChannel(s, k)) / 65536));
  const s = notch();
  assert.equal(shade(s, 1), 7 * 8 + 6);
  assert.equal(shade([...s].reverse(), 2), 6 * 8 + 7);
  for (const other of [
    { paveL: 5, sideL: 2 },
    { paveL: 3 },
    { walkL: 4 },
    { fillet: undefined },
  ]) {
    const rows = notch();
    Object.assign(rows[2], other);
    assert.equal(shade(rows, 2), 0);
  }
  const empty = notch();
  empty[0].left = 0.28;
  assert.equal(shade(empty, 2), 0);
});
