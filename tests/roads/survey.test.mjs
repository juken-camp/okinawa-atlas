import { test } from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { runModel } from "../../scripts/roads/model.mjs";
import { AREA } from "../../drive/roads/width.ts";

const x = -425,
  z = 353;
const mx = x * 690,
  mz = z * 690;
const box = (a, b, c, d) => [
  mx + a,
  mz + b,
  mx + c,
  mz + b,
  mx + c,
  mz + d,
  mx + a,
  mz + d,
];
const area = (a, b, c, d, ...holes) => [
  mx + a,
  mz + b,
  mx + c,
  mz + d,
  [box(a, b, c, d), ...holes],
];

test("那覇の標本で道路面の広さと左右の差が実際の外縁に反映される", async () => {
  const at = (t) =>
    new Vector3(x + ((Math.max(0, Math.min(1, t)) - 0.5) * 90) / 69, 0, z);
  const X = Math.round((x + 512) * 128),
    Z = Math.round((z - 256) * 128);
  await runModel({
    rows: [[6, X - 84, Z, X + 84, Z, 64]],
    at,
    survey: [area(-500, -60, 500, 42)],
    inspect: ({ g, requests }) => {
      const i = 30,
        v = 2 * i;
      const w = g.attributes.roadWidth.getX(v),
        lip = g.attributes.vergeM;
      assert.ok(g.userData.surveyCount > 40);
      assert.ok(g.userData.source[i] & AREA);
      assert.equal(
        requests.filter((u) => u.includes("tran/14002-6955")).length,
        1,
      );
      assert.ok(w >= 5.4 && w <= 7);
      assert.ok(lip.getY(v) - lip.getX(v) > 1);
      assert.ok(Math.abs(w * 0.5 + lip.getY(v) - 6) < 0.7);
      assert.ok(Math.abs(w * 0.5 + lip.getX(v) - 4.2) < 0.55);
      assert.ok(
        Math.abs(
          (g.attributes.position.getZ(v) + g.attributes.position.getZ(v + 1)) *
            0.5 -
            z,
        ) < 1e-4,
      );
    },
  });
});

import { sectionOutline, fitOutline } from "../../drive/roads/outline.ts";
import { BRIDGE } from "../../drive/street-profile.ts";
const axis = { x, z, nx: 0, nz: -1 };
test("横断の内周を飛び越さず、触れ合う複数面は一つの外形とする", () => {
  const island = area(-100, -78, 100, 35, box(-65, -55, 65, -33));
  const divider = area(-100, -40, 100, 40, box(-50, -10, 50, 10));
  const faces = [
    area(-100, -40, 100, -10),
    area(-100, -10, 100, 30),
    area(-100, -60, 100, -41),
  ];
  const w = sectionOutline([island], axis);
  assert.ok(Math.abs(w.left - 3.3) < 1e-5);
  assert.equal(w.right, 3.5);
  assert.equal(sectionOutline([divider], axis), undefined);
  assert.deepEqual(sectionOutline(faces, axis), { left: 4, right: 3 });
  assert.deepEqual(sectionOutline(faces, { ...axis, nz: 1 }), {
    right: 4,
    left: 3,
  });
  assert.deepEqual(sectionOutline(faces, { ...axis, z: z + 0.5 }), undefined);
});
test("別レベル・トンネル・橋・独立歩道に輪郭を適用せず、斜めの横切りと極端な幅を拒否", () => {
  const street = [area(-500, -52, 500, 37)];
  for (const [w, bits, kind, detail, faces] of [
    [6, 0, 16, {}, street],
    [6, BRIDGE, 6, {}, street],
    [6, 0, 6, { layer: 2 }, street],
    [2, 0, 2, { foot: 1 }, street],
    [6, 0, 6, {}, [area(-500, -150, 500, 130)]],
    [6, 0, 6, {}, [area(-500, -17, 500, 17)]],
    [6, 0, 6, {}, [area(-50, -300, 50, 300)]],
  ]) {
    const src = new Uint8Array(12);
    const rows = Array.from({ length: 12 }, (_, index) => ({
      ...axis,
      index,
      bits,
      link: { kind, detail },
      width: w,
      vergeL: 1,
      vergeR: 1,
    }));
    fitOutline(faces, rows, src);
    assert.ok(src.every((k) => k === 0));
    assert.ok(
      rows.every((s) => s.width === w && s.vergeL === 1 && s.vergeR === 1),
    );
  }
});

test("首里の路地に相当する短い輪郭欠測で幅が跳ねない", () => {
  const rows = Array.from({ length: 50 }, (_, index) => ({
    ...axis,
    x: x + ((index - 25) * 1.5) / 69,
    dx: 1,
    dz: 0,
    index,
    bits: 64,
    link: { kind: 7 },
    width: 7,
    vergeL: 1.54,
    vergeR: 1.54,
  }));
  const src = new Uint8Array(rows.length);
  fitOutline([area(-460, -40, -19, 29), area(19, -40, 460, 29)], rows, src);
  assert.ok(Math.abs(rows[25].width - rows[18].width) < 0.25);
  assert.ok(rows[18].width < 5.65);
  assert.equal(src[25] & AREA, 0);
  assert.ok(src[18] & AREA);
  for (let i = 1; i < rows.length; i++)
    assert.ok(Math.abs(rows[i].width - rows[i - 1].width) < 0.35);
});
