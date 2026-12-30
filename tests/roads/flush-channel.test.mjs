import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("石垣の左折で平らな側溝の接線を合わせ、既設縁石側をずらさない", () => {
  const { bytes, paths } = JSON.parse(
    execFileSync(
      process.execPath,
      [
        fileURLToPath(
          new URL("../../scripts/roads/turn-trace.mjs", import.meta.url),
        ),
      ],
      { encoding: "utf8" },
    ),
  );
  for (const p of [paths.gutter, paths.edge]) {
    assert.equal(p.count, 625);
    assert.ok(p.degrees.max < 9, JSON.stringify(p));
    assert.ok(p.maxAlong < 0.01 && p.maxAcross < 0.02);
  }
  assert.ok(paths.edge.maxKerb < 0.016);
  assert.ok(paths.guide.degrees.max < 7);
  assert.equal(bytes, 558072);
});

import { returnChannel } from "../../drive/roads/fillets.ts";
import { SIDEWALK } from "../../drive/street-profile.ts";
import { channelShift } from "../../scripts/roads/curve-sample.mjs";
import { courses } from "../../scripts/roads/courses.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";

test("平らな区間の内側だけで側溝を曲げ、縁石のある弦と両端の位置を保つ", () => {
  const strip = [0.16, 0.53, 0.85, 0.61, 0.3, 0.08].map((fillet, i) => ({
    fillet,
    sideL: 0,
    paveL: 1,
    width: 5.8,
    shoulderL: 0.25,
    x: (i * 1.5) / 69,
    z: 0,
    nx: 0,
    nz: 1,
    bits: 0,
    left: 0,
  }));
  for (const tag of [{ sideL: 2 }, { bits: SIDEWALK }]) {
    const rows = strip.map((p, i) => (i < 3 ? { ...p, ...tag } : p));
    assert.equal(returnChannel(rows, 2), 0);
    assert.ok(returnChannel(rows, 3) < -2048);
    assert.ok(returnChannel(rows, 4) < -2048);
    assert.equal(returnChannel(rows, 0), 0);
    assert.equal(returnChannel(rows, rows.length), 0);
    for (let i = 1; i < rows.length; i++) {
      const mark = returnChannel(rows, i);
      for (let k = 0; k <= 32; k++) {
        const t = k / 32,
          s = channelShift(mark, t);
        assert.ok(Math.abs(s) <= 0.203125);
        if (k === 0 || k === 32 || i < 3) assert.ok(s === 0);
      }
    }
  }
  assert.equal(channelShift(-1000, 0.5), 0);
  assert.equal(channelShift(34, 0.5), 0);
});

test("左側だけの補間に両頂点で同じ値を使い、停止距離と標示の区分を取り違えない", async () => {
  const c = courses.find((c) => c.id === "ishigaki");
  await inspectCourse(
    { ...c, metres: 159.2 },
    async ({ g, update, length }) => {
      const { markM, paving, vergeM } = g.attributes;
      const read = () => {
        const out = [];
        for (let k = 0; k < markM.count; k += 2) {
          const code = markM.getY(k);
          if (code > -2048) continue;
          assert.ok(markM.getX(k) <= -2048 && vergeM.getZ(k) > 0);
          assert.equal(code, markM.getY(k + 1));
          const style = paving.getZ(k) % 4;
          const word = 4 * (-2048 - code) + style;
          assert.equal(Math.fround(word), word);
          assert.equal(word % 4, style);
          out.push([k, code, style, markM.getZ(k), markM.getW(k)]);
        }
        return out;
      };
      const before = read();
      assert.ok(before.length >= 4);
      await update(0.85);
      await update(159.2 / length);
      assert.deepEqual(read(), before);
    },
  );
});
