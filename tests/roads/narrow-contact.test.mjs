import assert from "node:assert/strict";
import { test } from "node:test";
import { BRIDGE, ONE_WAY, UNPAVED } from "../../drive/street-profile.ts";
import { turnMargins } from "../../drive/roads/supports.ts";
import { AREA, ROAD_CLASS, WIDTH } from "../../drive/roads/width.ts";
import { courses } from "../../scripts/roads/courses.mjs";
import { surfaceAt } from "../../scripts/roads/contact.mjs";
import { inspectCourse, ribbonFilter } from "../../scripts/roads/geometry.mjs";

test("推定幅の狭路だけで斜交した断面の路肩を補い、橋・歩道・実測幅を保つ", () => {
  const sample = (index) => ({
    index,
    width: 3,
    vergeL: 0.38,
    vergeR: 0.38,
    dx: 1,
    dz: 0,
    nx: 0,
    nz: -1,
    link: { kind: 3, dx: index === 3 ? 0.65 : 1, dz: index === 3 ? 0.76 : 0 },
    bits: 0,
    left: 0,
    right: 0,
  });
  for (const [patch, source] of [
    [{}, WIDTH | ROAD_CLASS],
    [{}, AREA | ROAD_CLASS],
    [{ sideL: 2 }],
    [{ paveR: 3 }],
    [{ bits: BRIDGE }],
    [{ bits: UNPAVED }],
    [{ bits: ONE_WAY }],
    [{ span: {} }],
    [{ pavedGap: {} }],
    [{ median: {} }],
    [{ link: { kind: 3, dx: 0.65, dz: 0.76, detail: { layer: -1 } } }],
    [{ link: { kind: 3, dx: 0.65, dz: 0.76, detail: { paint: 2 } } }],
  ]) {
    const a = Array.from({ length: 7 }, (_, i) => sample(i));
    Object.assign(a[3], patch);
    turnMargins(a, new Uint8Array(a.length).fill(source ?? ROAD_CLASS), 1.5);
    assert.ok(a.every((v) => v.vergeL === 0.38 && v.vergeR === 0.38));
  }
  const a = Array.from({ length: 7 }, (_, i) => sample(i));
  turnMargins(a, new Uint8Array(a.length).fill(ROAD_CLASS), 1.5);
  assert.ok(a[3].vergeL > 1);
  assert.ok(
    a.every((v) => v.width === 3 && v.vergeL === v.vergeR && v.vergeL <= 1.131),
  );
  for (let i = 1; i < a.length; i++)
    assert.ok(Math.abs(a[i].vergeL - a[i - 1].vergeL) <= 0.2851);
});

test("那覇の狭い連続カーブで前後輪を支え、車線や車幅を追加しない", async () => {
  const c = courses.find((v) => v.id === "naha");
  await inspectCourse({ ...c, metres: 1264 }, ({ g, at, t, length, size }) => {
    const origin = at(t),
      lane = surfaceAt(g, origin.x, origin.z, 0, 0, 22);
    const visible = ribbonFilter(g);
    const { offsetM: o, roadWidth: w, streetInfo: s } = g.attributes;
    for (let j = 1258 * 20; j <= 1273 * 20; j++) {
      const f = j / 20 / length,
        u = f * (o.count / 2 - 1),
        k = Math.round(u) * 2;
      const offset =
        (1 - (u % 1)) * o.getX(Math.floor(u) * 2) +
        (u % 1) * o.getX(Math.ceil(u) * 2);
      assert.equal(w.getX(k), 3);
      assert.equal(s.getX(k), 0);
      assert.ok(offset > 0.18);
      const p = at(f).sub(origin).multiplyScalar(69);
      for (const [ahead, back] of [
        [0.095 / size, (0.55 * 0.095) / size],
        [2 / length, 2 / length],
      ]) {
        const d = at(f + ahead)
          .sub(at(f - back))
          .normalize();
        for (const fore of [-1.34, 1.34])
          for (const side of [-0.91, 0.91]) {
            const X = p.x + d.x * fore + d.z * (offset + side),
              Z = p.z + d.z * fore - d.x * (offset + side);
            assert.ok(Number.isFinite(lane(X, Z, visible)), j / 20 + " m");
          }
      }
    }
  });
});
