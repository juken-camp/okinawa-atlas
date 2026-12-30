import { test } from "node:test";
import assert from "node:assert/strict";
import { BufferGeometry, Float32BufferAttribute } from "three";
import { BRIDGE } from "../../drive/street-profile.ts";
import { network } from "../../drive/roads/network.ts";
import { approachBanks, dressBanks } from "../../drive/roads/approach-banks.ts";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { approachRoutes } from "../../scripts/roads/approach-routes.mjs";
import { localSurfaces } from "../../scripts/roads/branch-contact.mjs";

function side({
  sea,
  height = () => 60 / 69,
  wall = false,
  other,
  path,
  gap = false,
  missing = false,
} = {}) {
  const rows = [
    [6, -80 / 69, 0, 0, 0, BRIDGE, { layer: 1 }],
    [6, 0, 0, 100 / 69, 0, 0],
    [6, 100 / 69, 0, 140 / 69, 0, 0],
  ];
  if (other) rows.push(other);
  const g = network(rows);
  const mesh = new BufferGeometry(),
    p = [],
    c = [],
    idx = [];
  for (let i = 0; i <= 20; i++) {
    for (const z of [-3, 3]) {
      p.push(
        (5 * i + (gap && i === 8 ? 13 : 0)) / 69,
        (70 - 0.4 * i) / 69,
        z / 69,
      );
      c.push(-z, 5 * i, 3, 2);
    }
    const a = 2 * i;
    if (i) idx.push(a - 2, a - 1, a, a, a - 1, a + 1);
  }
  mesh.setIndex(idx);
  mesh.setAttribute("position", new Float32BufferAttribute(p, 3));
  mesh.setAttribute("carriage", new Float32BufferAttribute(c, 4));
  const ranges = new Map([
    [g.links.get(rows[1]), missing ? undefined : [0, idx.length]],
  ]);
  const walls = wall ? [[40 / 69, 10 / 69, 55 / 69, 12 / 69]] : [];
  approachBanks(
    mesh,
    ranges,
    height,
    g,
    walls,
    path ? network([path]) : undefined,
    sea,
  );
  const result = (mesh.userData.approachBanks ?? []).map((rim) =>
    Math.sign(mesh.attributes.position.getZ(rim[0].i)),
  );
  mesh.dispose();
  return result;
}
test("橋と末端に近づかず、連続する地上側の輪郭だけに沿う", () => {
  assert.deepEqual(side(), [-1, 1]);
  assert.deepEqual(side({ missing: true }), []);
  assert.deepEqual(side({ gap: true }), []);
});
test("法面の片側に海・壁・別道路・歩道・高架があればその側だけを見送る", () => {
  const path = [5, 35 / 69, 12 / 69, 60 / 69, 12 / 69, 0];
  const bridge = [...path.slice(0, 5), BRIDGE, { layer: 1 }];
  for (const opts of [
    { wall: true },
    { other: path },
    { other: bridge },
    { path },
    { sea: (x, z) => z * 69 - 12 },
    { height: (x, z) => (z * 69 < 8 ? 60 / 69 : 0.01) },
  ])
    assert.deepEqual(side(opts), [-1]);
  assert.deepEqual(side({ sea: () => 0 }), []);
});
test("実際の行程端で法尻が地形にかかり、路面の下に納まる", async () => {
  const c = approachRoutes().find((q) => q.id === "approach-takuji");
  await inspectCourse(c, async (ctx) => {
    const m = 2;
    await ctx.update(m / ctx.length);
    const { batch, p, ground, branches, route, visible } = localSurfaces(
      ctx,
      m,
      144,
    );
    const rows = batch.userData.approachBanks;
    assert.equal(rows?.length, 2);
    const b = {
      ox: p.x,
      oz: p.z,
      position: [],
      aprons: [],
      vertex(x, y, z) {
        this.position.push(x, y, z);
      },
      strip() {},
    };
    dressBanks(b, batch);
    assert.ok(b.position.length > 0);
    let i = 0;
    for (const edge of rows) {
      assert.ok(edge.length > 10);
      let prev;
      for (const row of edge) {
        const [x, y, z, , , , a, h, d] = b.position.slice(i, i + 9);
        i += 9;
        const top = branches(x, z);
        assert.ok(
          top != null && top - y > 0.11,
          JSON.stringify({ x, y, z, top }),
        );
        assert.ok(Math.hypot(row.dx, row.dz) <= 9.001);
        const point = [a, h, d];
        for (let j = 0; j <= 12; j++) {
          const [u, v, w] = prev
            ? point.map((n, k) => prev[k] + (j * (n - prev[k])) / 12)
            : point;
          assert.ok(ground(u, w) - v > 0.22);
          assert.equal(route(u, w, visible), undefined);
        }
        prev = point;
      }
    }
  });
});
