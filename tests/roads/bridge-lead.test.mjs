import { test } from "node:test";
import assert from "node:assert/strict";
import { BufferGeometry, Float32BufferAttribute } from "three";
import { BRIDGE, SIDEWALK } from "../../drive/street-profile.ts";
import { network } from "../../drive/roads/network.ts";
import { leadEdges, fitLeads } from "../../drive/roads/bridge-lead.ts";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import {
  approachRoutes,
  reverseApproaches,
} from "../../scripts/roads/approach-routes.mjs";
import { leadContact } from "../../scripts/roads/lead-contact.mjs";

function trial({
  other,
  angle = 0,
  extra = false,
  side = false,
  missing = false,
  coast = false,
  raw = 69,
  cuts = [],
  wall = false,
  bent = false,
} = {}) {
  const rows = [
    [6, -90 / 69, 0, 0, 0, BRIDGE, { layer: 1 }],
    [6, 0, 0, 30 / 69, angle / 69, side ? SIDEWALK : 0],
  ];
  if (extra) rows.push([6, 0, 0, 0, 20 / 69, 0]);
  if (other) rows.push(other);
  const graph = network(rows);
  const mesh = new BufferGeometry(),
    g = new BufferGeometry(),
    p = [],
    c = [];
  g.setAttribute(
    "position",
    new Float32BufferAttribute([-1, 1, 0, -1, 1, 0, 0, 1, -0.1, 0, 1, 0.1], 3),
  );
  const bridge = graph.links.get(rows[0]),
    arm = graph.links.get(rows[1]);
  const s = {
    x: 0,
    z: 0,
    index: 1,
    m: 90,
    dx: 1,
    dz: 0,
    nx: 0,
    nz: -1,
    bits: BRIDGE,
    width: 6,
    link: bridge,
    forward: true,
    vergeL: 1.48,
    vergeR: 1.48,
  };
  const leads = leadEdges([s], g);
  if (!leads) return [];
  for (let i = 0; i <= 5; i++)
    for (const z of [-3, 3]) {
      p.push((i * 6) / 69, (70 + (bent && i === 1 ? 4 : 0)) / 69, z / 69);
      c.push(-z, i * 6, 3, 2);
    }
  mesh.setAttribute("position", new Float32BufferAttribute(p, 3));
  mesh.setAttribute("carriage", new Float32BufferAttribute(c, 4));
  const info = leads.get(arm);
  if (!missing) {
    info.first = 0;
    info.last = p.length / 3;
  }
  const walls = wall ? [[0, 4 / 69, 6 / 69, 4 / 69]] : [];
  fitLeads(
    mesh,
    leads,
    graph,
    undefined,
    walls,
    () => raw / 69,
    [[], cuts],
    coast ? () => -2 : undefined,
  );
  return mesh.userData.leads ?? [];
}

test("橋の先の同じ道にだけ路肩を戻し、別の腕・壁・歩道・海岸を空ける", () => {
  const runs = trial();
  assert.equal(runs.length, 2);
  for (const r of runs) {
    assert.ok(r.length >= 7);
    assert.ok(Math.abs(Math.abs(r[0].dz) - 1.48) < 0.01);
    assert.ok(Math.abs(r.at(-1).dz) < 1e-6);
    for (let i = 1; i < r.length; i++) assert.ok(r[i].m > r[i - 1].m);
  }
  for (const opt of [
    { extra: true },
    { angle: 12 },
    { coast: true },
    { side: true },
    { raw: 50 },
    { missing: true },
    { bent: true },
  ])
    assert.equal(trial(opt).length, 0, JSON.stringify(opt));
  for (const opt of [
    { wall: true },
    { other: [6, 0, 6 / 69, 22 / 69, 6 / 69, 0] },
  ]) {
    const safe = trial(opt);
    assert.equal(safe.length, 1);
    assert.ok(safe[0][0].dz < 0);
  }
});
test("元地面のほうが高い時は、同じ取付路に既存の切土が届くことを要求する", () => {
  const cuts = [0, 0, 70 / 69, 0, 24 / 69, 0, 70 / 69, 6];
  assert.equal(trial({ raw: 70.18 }).length, 0);
  assert.equal(trial({ raw: 70.18, cuts }).length, 2);
  assert.equal(trial({ raw: 70.32, cuts }).length, 0);
  assert.equal(
    trial({ raw: 70.18, cuts: [0, -1, 70 / 69, 0, 24 / 69, -1, 70 / 69, 6] })
      .length,
    0,
  );
});

test("車始点・逆徒歩終点の両側とも行程外6 mで10 cmごとに舗装が連続する", async () => {
  const list = [...approachRoutes(), ...reverseApproaches()].filter((c) =>
    ["approach-takuji", "approach-takuji-walk-rev"].includes(c.id),
  );
  assert.equal(list.length, 2);
  for (const c of list)
    await inspectCourse(c, async (ctx) => {
      const data = await leadContact(ctx, c.mode === "walk");
      assert.equal(data.runs, 2);
      for (const r of data.rows) {
        assert.equal(r.samples, 660);
        assert.deepEqual(
          [r.low, r.high, r.terrain, r.missing],
          [0, 0, 0, 0],
          JSON.stringify(r),
        );
        assert.ok(r.dropMm < 70 && r.stepMm < 36, JSON.stringify(r));
      }
    });
});
