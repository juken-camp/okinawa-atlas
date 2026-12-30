import { test } from "node:test";
import assert from "node:assert/strict";
import { network } from "../../drive/roads/network.ts";
import { cutShoulders } from "../../drive/roads/cut-shoulders.ts";
import { BRIDGE } from "../../drive/street-profile.ts";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { localSurfaces } from "../../scripts/roads/branch-contact.mjs";
import { approachRoutes } from "../../scripts/roads/approach-routes.mjs";

function corner({
  grade = 0.11,
  height = 42,
  bits = 0,
  arm = 3,
  layer = 0,
  angle = 0,
  strips = true,
  sea,
  under = 0,
  linkTag = 0,
  half = 8.4,
  station = 0,
} = {}) {
  const rows = [
    [6, 0, -40 / 69, 0, 0, linkTag],
    [6, 0, 0, 0, 40 / 69, 0],
    [arm, 0, 0, 22 / 69, angle / 69, bits, { layer }],
  ];
  const graph = network(rows);
  const samples = Array.from({ length: 21 }, (_, index) => {
    const m = (index - 10) * 1.5;
    return {
      index,
      m,
      x: 0,
      z: m / 69,
      nx: 1,
      nz: 0,
      link: graph.links.get(rows[m < 0 ? 0 : 1]),
      bits: linkTag,
      width: 6,
      vergeR: 1.2,
      vergeL: 1.4,
      halfStrip: half,
    };
  });
  const links = strips ? [0, 0, 40 / 69, 0, 5 / 69, 0, 40 / 69, 3.01] : [];
  const batch = {
    sections: [],
    row(s, h, p) {
      for (const [d, dy] of p) assert.ok(d > 0 && d < 4.4 && dy < 0);
      return this.sections.push([s, h, p]);
    },
    cap() {},
    strip() {},
  };
  return cutShoulders(
    batch,
    samples,
    (s) => 40 + s.m * grade,
    () => height / 69,
    links,
    { under: new Uint8Array(21).fill(under), sea },
    station,
  );
}
test("切土の交差側だけを舗装の内側で支える", () => {
  assert.ok(corner() > 0);
});
test("別層・橋・海・未造成・平坦路や描画範囲外に施工しない", () => {
  for (const opts of [
    { layer: 1 },
    { bits: BRIDGE },
    { linkTag: BRIDGE },
    { under: 1 },
    { grade: 0.04 },
    { strips: false },
    { height: 39 },
    { arm: 6 },
    { angle: 28 },
    { sea: () => -3 },
    { half: 4 },
    { station: 190 },
  ])
    assert.equal(corner(opts), 0, JSON.stringify(opts));
});
test("急な取付けの枝道側で路端の下が地形まで抜けない", async () => {
  const c = approachRoutes().find((q) => q.id === "approach-takuji");
  await inspectCourse(c, async (ctx) => {
    const m = 1250;
    await ctx.update(m / ctx.length);
    const { at, length } = ctx;
    const { p, ground, route, visible, base } = localSurfaces(ctx, m, 65);
    for (let s = 1294; s <= 1299; s += 0.25) {
      const t = s / length,
        v = at(t + 0.18 / length)
          .sub(at(t - 0.18 / length))
          .normalize();
      const u = at(t),
        x = (u.x - p.x) * 69 - v.z * 4.335,
        z = (u.z - p.z) * 69 + v.x * 4.335;
      const h = route(x, z, visible);
      assert.ok(h != null);
      const gap = base(x, z, h, ground(x, z));
      assert.ok(gap >= -0.02 && gap < 0.3, JSON.stringify({ s, gap }));
    }
  });
});
