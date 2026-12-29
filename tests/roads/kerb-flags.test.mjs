import { test } from "node:test";
import assert from "node:assert/strict";
import { cornerShoulder } from "../../drive/roads/round-turns.ts";
import { BRIDGE } from "../../drive/street-profile.ts";
import { AREA } from "../../drive/roads/width.ts";
import { courses } from "../../scripts/roads/courses.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";

function corner(left = true) {
  return {
    link: { kind: 5 },
    bits: 0,
    left: left ? 0 : 1,
    right: left ? 1 : 0,
    width: 5.4,
    sideL: 2,
    sideR: 2,
    paveL: 4,
    paveR: 4,
    vergeL: 1.8,
    vergeR: 1.8,
    dx: 1,
    dz: 0,
    nx: 0.6,
    nz: -0.8,
  };
}
test("地上の角と橋の路肩は同じ断面にも隣接する断面にも入れない", () => {
  for (const left of [true, false]) {
    const good = corner(left);
    assert.equal(cornerShoulder([good], 0, 0, 0), true);
    assert.equal(good[left ? "shoulderL" : "shoulderR"], 0.5);
    assert.equal(good[left ? "shoulderR" : "shoulderL"], undefined);
    for (let i = 0; i <= 2; i++) {
      const rows = [corner(left), corner(left), corner(left)];
      rows[i].span = {};
      assert.equal(cornerShoulder(rows, 1, 0, 0), false);
    }
    for (let n = 1; n <= 9; n++)
      assert.equal(cornerShoulder([corner(left)], 0, 0, n), false);
  }
  for (const patch of [
    { bits: BRIDGE },
    { link: { kind: 5, detail: { layer: 1 } } },
    { walkL: 3.2 },
    { vergeL: 1.3 },
    { nx: 0, nz: -1 },
    { left: 0.8 },
  ])
    assert.equal(cornerShoulder([{ ...corner(), ...patch }], 0, 0, 0), false);
  assert.equal(cornerShoulder([corner()], 0, AREA, 0), false);
});
test("石垣の路肩を橋の白線にせず、来間大橋の路肩と角の符号を混ぜない", async () => {
  for (const id of ["ishigaki", "kurima"]) {
    const c = courses.find((c) => c.id === id);
    await inspectCourse(c, ({ g, scene }) => {
      let marked = 0,
        deck = 0;
      for (const mesh of [
        g,
        scene.getObjectByName("road-pavement")?.geometry,
      ]) {
        if (!mesh) continue;
        const { paving } = mesh.attributes;
        assert.ok(paving.array instanceof Uint8Array);
        const signed = (i, get) =>
          Math.floor(paving[get](i) / 8) *
          (paving.getZ(i) >= 64 ? -0.25 : 0.25);
        for (let i = 0; i < paving.count; i++) {
          const z = paving.getZ(i),
            isCorner = z >= 64;
          const blend = Math.floor((z % 64) / 4);
          assert.ok(blend <= 9 && z % 4 <= 2);
          assert.ok(paving.getX(i) <= 69 && paving.getY(i) <= 69);
          assert.ok(paving.getW(i) <= 72);
          if (isCorner) {
            assert.equal(blend, 0);
            assert.ok(z <= 66);
            const left = signed(i, "getY"),
              right = signed(i, "getX");
            assert.ok(left < 0 !== right < 0);
            assert.ok(Math.min(left, right) >= -0.5);
            marked++;
          } else {
            assert.ok(z <= 38);
            if (blend === 9) deck++;
          }
        }
        // Test the actual index edges, including the two diagonal choices.
        for (let k = 0; k < mesh.index.count; k += 3)
          for (let j = 0; j < 3; j++) {
            const a = mesh.index.getX(k + j),
              b = mesh.index.getX(k + ((j + 1) % 3));
            for (const axis of ["getX", "getY"])
              assert.ok(signed(a, axis) * signed(b, axis) >= 0);
          }
      }
      assert.ok(id === "ishigaki" ? marked > 0 : deck > 0);
    });
  }
});
