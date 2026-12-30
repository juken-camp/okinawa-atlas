import { test } from "node:test";
import assert from "node:assert/strict";
import { network } from "../../drive/roads/network.ts";
import { landward } from "../../drive/roads/landward.ts";
import { BRIDGE } from "../../drive/street-profile.ts";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { approachRoutes } from "../../scripts/roads/approach-routes.mjs";
import { baseContact } from "../../scripts/roads/branch-contact.mjs";

function approach(overrides = {}) {
  const {
    width = 6,
    bits = 0,
    offset = 0,
    layer = 0,
    crossing,
    paths,
    fork,
    raw = () => 65 / 69,
    height = 76,
    sea,
    levels,
    grade = (x, z, e, y) => y + (10.96 - x * 69 * 0.1) / 69,
    under = 0,
    tag = true,
    extra = {},
  } = overrides;
  const rows = [
    [6, -80 / 69, 0, 0, 0, tag ? BRIDGE : 0, { layer: 1 }],
    [width, 0, 0, 45 / 69, 0, bits, { layer }],
    [6, 45 / 69, 0, 85 / 69, 0, 0],
    [6, 85 / 69, 0, 130 / 69, 0, 0],
  ];
  if (crossing) rows.push(crossing);
  if (fork) rows.push([3, 45 / 69, 0, 45 / 69, 20 / 69, 0]);
  const graph = network(rows);
  const bridge = graph.links.get(rows[0]);
  const s = {
    x: offset / 69,
    z: 0,
    dx: 1,
    dz: 0,
    index: 1,
    link: bridge,
    bits: BRIDGE,
    forward: true,
    ...extra,
  };
  const geo = {
    attributes: { position: { count: 4, getY: () => height / 69 } },
    userData: { under: [0, under] },
  };
  const carried = new Set();
  landward(
    graph,
    paths,
    [{ index: 0 }, s],
    geo,
    raw,
    sea,
    grade,
    carried,
    levels,
  );
  assert.ok(!carried.has(bridge));
  return Array.from(carried, (e) =>
    rows.findIndex((r) => graph.links.get(r) === e),
  );
}
test("実橋の終端から連続する地上の取付けだけを通常の支持高までつなぐ", () => {
  assert.deepEqual(approach(), [1, 2]);
});
test("途切れた接続・別層・海岸・坑道・地上へ戻らない延長には補わない", () => {
  const across = [5, 60 / 69, -15 / 69, 60 / 69, 15 / 69, 0];
  for (const change of [
    { tag: false },
    { offset: 1 },
    { width: 4 },
    { bits: BRIDGE },
    { layer: 1 },
    { fork: true },
    { crossing: across },
    { paths: network([across]) },
    { under: 1 },
    { extra: { opposite: {} } },
    { extra: { span: {} } },
    { sea: () => -3 },
    { height: 68 },
    { raw: (x, z) => (z > 0 ? 1 : 65) / 69 },
    { levels: { grade: () => 0 } },
    { grade: () => undefined },
    { grade: () => 75 / 69 },
    { grade: () => 66 / 69 },
    { grade: (x) => (72 + 0.2 * x * 69) / 69 },
  ])
    assert.deepEqual(approach(change), [], Object.keys(change).join(","));
});

test("タクジ東口の橋端から続く道路で地上側の重心に支持面がある", async () => {
  const c = approachRoutes().find((q) => q.id === "approach-takuji");
  await inspectCourse(
    { ...c, mode: "walk", from: c.to, to: c.from },
    async (ctx) => {
      const m = ctx.length - 2.6;
      await ctx.update(m / ctx.length);
      const rows = baseContact(ctx, m, 128);
      assert.ok(rows.length >= 32);
      for (const p of rows)
        assert.ok(p.gap <= 0.27 && p.gap >= -0.02, JSON.stringify(p));
    },
    { trackArms: true },
  );
});
