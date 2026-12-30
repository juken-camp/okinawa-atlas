import test from "node:test";
import assert from "node:assert/strict";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { shoreRoutes } from "../../scripts/roads/shore-routes.mjs";
import { shoreFill } from "../../drive/roads/shore-fill.ts";

const { Details } = await import("../../drive/roads/details.ts");
const coastal = (uv, i) => uv.getY(i) > 0.78 && uv.getY(i) < 0.93;

test("護岸だけに測点を付け、支持面・通常の盛土・歩道の属性を保つ", () => {
  const b = new Details(11, 24);
  const station = (m) => ({ m, x: 11 + (m - 120) / 69, z: 24, nx: 0, nz: 1 });
  const profile = (n) =>
    b.row(
      station(121),
      4,
      Array.from({ length: n }, (_, i) => [i / 10, 0, 0x777777]),
    );
  b.banks.push(profile(8));
  b.kerbs.push(profile(6), 100);
  b.walks.push(profile(5), 200, 2, 8);
  b.walks.push(profile(5), 300, 2, 16);
  b.retaining.push(profile(6), 2, 1.9);
  const first = b.position.length / 3;
  const runs = [-1, 1].map((side, i) =>
    [120, 121.5, 123].map((m) => ({
      s: station(m),
      side,
      y: 4,
      outer: 6,
      back: i ? 0 : 7,
    })),
  );
  assert.equal(shoreFill(b, runs), 4);
  const end = b.position.length / 3;
  assert.equal(end - first, 48);
  b.folded = profile(5);
  const old = Object.assign(new Details(11, 24), {
    position: b.position,
    tint: b.tint,
    faces: b.faces,
    folded: b.folded,
    banks: [0, ...Array.from({ length: 6 }, (_, i) => first + i * 8)],
    walks: b.walks,
    kerbs: b.kerbs,
    retaining: b.retaining,
  }).bake();
  const g = b.bake();
  assert.deepEqual(Object.keys(g.attributes), Object.keys(old.attributes));
  for (const key of ["position", "color"])
    assert.deepEqual(g.attributes[key].array, old.attributes[key].array);
  assert.deepEqual(g.index.array, old.index.array);
  const { uv } = g.attributes,
    plain = old.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const inside = i >= first && i < end;
    assert.equal(coastal(uv, i), inside);
    if (!inside) {
      assert.equal(uv.getX(i), plain.getX(i));
      assert.equal(uv.getY(i), plain.getY(i));
      continue;
    }
    const k = i - first;
    if (k % 8 < 4) assert.equal(uv.getX(i), runs.flat()[Math.floor(k / 8)].s.m);
    assert.ok(Math.abs((uv.getY(i) - 0.8) * 10 - plain.getX(i)) < 1e-6);
  }
  // Each cap spans the full depth of its bank, despite sharing a
  // single road station. Projected wall UVs must cover positive area.
  const { position } = g.attributes;
  for (let i = 0; i < g.index.count; i += 3) {
    const a = g.index.getX(i),
      b = g.index.getX(i + 1),
      c = g.index.getX(i + 2);
    const area =
      (uv.getX(b) - uv.getX(a)) * (position.getY(c) - position.getY(a)) -
      (uv.getX(c) - uv.getX(a)) * (position.getY(b) - position.getY(a));
    if (
      Math.floor((a - first) / 8) === Math.floor((b - first) / 8) &&
      Math.floor((a - first) / 8) === Math.floor((c - first) / 8)
    )
      assert.ok(Math.abs(area) > 0.001);
  }
  old.dispose();
  g.dispose();
});

test("北部の護岸を読み直しても海際の測点と天端が動かず、鋼材に混ざらない", async () => {
  const c = shoreRoutes().find((q) => q.id === "shore-north-car");
  await inspectCourse({ ...c, metres: 1280 }, async (ctx) => {
    let before;
    for (const m of [1280, 1160, 1330]) {
      await ctx.update(m / ctx.length);
      const detail = ctx.scene.getObjectByName("road-details");
      const g = detail.geometry,
        { uv, position: p } = g.attributes;
      for (let i = 0; i < g.index.count; i += 3) {
        const painted = coastal(uv, g.index.getX(i));
        assert.equal(coastal(uv, g.index.getX(i + 1)), painted);
        assert.equal(coastal(uv, g.index.getX(i + 2)), painted);
      }
      const steel =
        ctx.scene.getObjectByName("road-steel").geometry.attributes.uv;
      for (let i = 0; i < steel.count; i++)
        assert.equal(coastal(steel, i), false);
      const row = [];
      for (let i = 0; i < p.count; i++) {
        if (!coastal(uv, i) || Math.abs(uv.getX(i) - 1222.14) > 0.1) continue;
        row.push([
          uv.getX(i),
          uv.getY(i),
          p.getX(i) + detail.position.x * 69,
          p.getY(i),
          p.getZ(i) + detail.position.z * 69,
        ]);
        if (row.length === 4) break;
      }
      assert.equal(row.length, 4);
      const [a, b, c] = row;
      assert.ok(b[3] - a[3] > 2 && Math.hypot(b[2] - a[2], b[4] - a[4]) < 0.24);
      assert.ok(c[3] - b[3] > 1 && Math.hypot(c[2] - b[2], c[4] - b[4]) < 0.07);
      if (before)
        for (const [i, value] of row.flat().entries())
          assert.ok(Math.abs(value - before[i]) < 0.001);
      before = row.flat();
    }
  });
});
