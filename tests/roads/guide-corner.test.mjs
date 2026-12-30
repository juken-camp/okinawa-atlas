import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { courses } from "../../scripts/roads/courses.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { returnShift } from "../../scripts/roads/curve-sample.mjs";

test("石垣港側の左折で区間内部を含む案内が折れず、路肩へ移動しない", () => {
  const file = fileURLToPath(
    new URL("../../scripts/roads/turn-trace.mjs", import.meta.url),
  );
  const {
    paths: { guide, gutter, edge },
  } = JSON.parse(execFileSync(process.execPath, [file], { encoding: "utf8" }));
  assert.equal(guide.count, 625);
  assert.ok(guide.degrees.max < 7, JSON.stringify(guide));
  assert.ok(guide.maxAcross < 0.02 && guide.maxAlong < 0.01);
  for (const row of [edge, gutter])
    assert.ok(row.maxAcross < 0.02 && row.degrees.max < 60);
  assert.ok(edge.maxKerb < 0.02);
});

test("左折内側の案内をつなげ、進行・戻りで停止線と舗装の情報を保つ", async () => {
  const route = courses.find((c) => c.id === "ishigaki");
  await inspectCourse(
    { ...route, metres: 159.2 },
    async ({ g, update, length }) => {
      const { markM: m, uv, paving, vergeM } = g.attributes;
      const read = () => {
        const cells = [];
        for (let k = 2; k < m.count - 2; k += 2) {
          if (uv.getY(k) < 150 || uv.getY(k) > 180) continue;
          const raw = m.getX(k),
            next = m.getX(k + 2);
          if (raw > -2048 && next > -2048) continue;
          assert.equal(returnShift(raw, 1), returnShift(next, 0));
          if (raw > -2048) continue;
          assert.equal(m.getX(k + 1), raw);
          // Both reserved components must be absent as stop positions.
          assert.ok(m.getY(k) <= -1000);
          assert.equal(m.getY(k + 1), m.getY(k));
          assert.ok(vergeM.getZ(k) > 0);
          const v = Math.fround(
            -1 -
              (paving.getX(k) % 8) -
              8 * (paving.getY(k) % 8) -
              64 * (-2048 - raw),
          );
          const bits = -1 - v;
          assert.equal(bits % 8, paving.getX(k) % 8);
          assert.equal(Math.floor(bits / 8) % 8, paving.getY(k) % 8);
          assert.equal(Math.floor(bits / 64), -2048 - raw);
          for (const t of [0, 0.125, 0.5, 0.875, 1])
            assert.ok(Math.abs(returnShift(raw, t)) <= 0.15625);
          cells.push([k, raw, m.getY(k), m.getZ(k), m.getW(k)]);
        }
        return cells;
      };
      const initial = read();
      assert.ok(initial.length > 3);
      for (const metres of [35, 390, 1500, 159.2]) {
        await update(metres / length);
        if (metres !== 1500) assert.deepEqual(read(), initial);
      }
    },
  );
});
