import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { shoreRoutes } from "../../scripts/roads/shore-routes.mjs";
import { surfaceAt } from "../../scripts/roads/contact.mjs";
import { BufferGeometry, Float32BufferAttribute, Mesh } from "three";
import { deckSteel } from "../../scripts/roads/bridge-shell.mjs";

// Public ways across the Hija river. OSM © OpenStreetMap contributors.
const a = { lon: 127.7482328, lat: 26.3644934, name: "比謝川北" },
  b = { lon: 127.7483032, lat: 26.3636831, name: "比謝川南" };
const west = { lon: 127.7481842, lat: 26.3644966, name: "西歩道北" },
  south = { lon: 127.7482573, lat: 26.3636774, name: "西歩道南" };
const bank = shoreRoutes().find((c) => c.id === "shore-central-walk");
const crossing = { ...bank, from: a, to: b, mode: "car", metres: 12 };
const x0 = -41107 / 128,
  z0 = 13888 / 128;
const length = Math.hypot(13, 169),
  dx = 13 / length,
  dz = 169 / length;

function check(ctx, expected) {
  const steel = ctx.scene.getObjectByName("road-steel");
  const branch = ctx.scene.children.find(
    (o) => o.geometry?.attributes?.carriage,
  );
  const road = surfaceAt(branch.geometry, x0, z0);
  const high =
    steel.visible &&
    surfaceAt(
      steel.geometry,
      x0,
      z0,
      steel.position.x,
      steel.position.z,
      120,
      69 * steel.scale.x,
    );
  const clearance = deckSteel(steel, { x: x0, z: z0 }, 120);
  let cross = 0,
    side = 0;
  for (let m = 2; m < 90; m += 0.1) {
    const x = dx * m,
      z = dz * m;
    const y = road(x, z);
    assert.ok(Number.isFinite(y));
    if (expected) {
      // Check both wings even when walking on only one of them.
      for (const r of [-5.4, 0, 5.4]) {
        const { rise, overhead } = clearance(x + dz * r, z - dx * r, y);
        assert.ok(
          rise != null && rise >= -0.3 && rise <= 0.003,
          JSON.stringify({ m, r, rise }),
        );
        if (overhead != null)
          assert.ok(overhead > 6, JSON.stringify({ m, r, overhead }));
      }
    }
    const under = (r) => (high ? high(x + dz * r, z - dx * r) : undefined);
    const above = (under(0) ?? -Infinity) - y;
    if (above > 1) {
      assert.ok(above > 6 && m > 25 && m < 83, JSON.stringify({ m, above }));
      cross++;
    }
    if (
      (under(-7.05) ?? -Infinity) > y + 3 &&
      (under(7.05) ?? -Infinity) > y + 3
    )
      side++;
  }
  if (expected) {
    assert.ok(side > 490, JSON.stringify({ side }));
    assert.ok(cross > 18, JSON.stringify({ cross }));
  } else assert.deepEqual([side, cross], [0, 0]);
}
test("比謝川大橋の両側のアーチと頭上の横材を岸・橋上・独立歩道から検査する", async () => {
  for (const c of [
    bank,
    crossing,
    { ...crossing, from: b, to: a },
    { ...bank, from: west, to: south, metres: 20 },
  ]) {
    await inspectCourse(c, async (ctx) => {
      for (const m of c === bank ? [50, 210, 50] : [10, 72]) {
        await ctx.update(m / ctx.length);
        check(ctx, true);
      }
    });
  }
});
test("河岸側の共有標高でも床版と横構を分けて検査する", async () => {
  await inspectCourse(
    bank,
    async (ctx) => {
      await ctx.update(50 / ctx.length);
      check(ctx, true);
    },
    { sharedHeight: true, portalPairs: true },
  );
});
test("階層が未確認の河口に上部工を追加しない", async () => {
  await inspectCourse(bank, (ctx) => check(ctx, false), {
    offline: ["roads/v2/3501-1736.bin"],
  });
});

test("横材より低い突出や桁下不足を見落とさない", () => {
  const geometry = new BufferGeometry();
  const steel = new Mesh(geometry);
  steel.scale.setScalar(1 / 69);
  const check = (...levels) => {
    const positions = levels.flatMap((y) => [-1, y, -1, 1, y, -1, 0, y, 1]);
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    return deckSteel(steel, { x: 0, z: 0 }, 2)(0, 0, 1);
  };
  assert.deepEqual(check(0.9, 7.5, 8), { rise: -0.1, overhead: 6.5 });
  assert.deepEqual(check(0.9, 7.5, 1.004), { rise: 0.004, overhead: 6.5 });
  assert.deepEqual(check(0.9, 6.99, 8), { rise: 5.99, overhead: 7 });
  geometry.dispose();
  steel.material.dispose();
});

test("対応する直線の橋を確認し、経路の交差、傾斜過大、別構造物を除く", async () => {
  const { Details } = await import("../../drive/roads/details.ts");
  const { archDesign, throughArches } = await import(
    "../../drive/roads/through-arch.ts"
  );
  const e = {
    kind: 6,
    bits: 65,
    width: 6,
    detail: { layer: 1 },
    a: { x: x0, z: z0 },
    b: { x: x0 + 13 / 128, z: z0 + 169 / 128 },
  };
  const design = archDesign(e);
  assert.ok(design);
  for (const patch of [
    { bits: 1 },
    { width: 5 },
    { structure: {} },
    { fill: {} },
    { detail: { layer: 0 } },
    { a: e.b, b: e.a },
  ]) {
    assert.equal(archDesign({ ...e, ...patch }), undefined);
  }
  const mesh = new BufferGeometry();
  mesh.userData.throughArches = [{ seats: [0, 2], design, onRoute: true }];
  function draw(crossfall, climb, samples = []) {
    const v = [];
    for (const [j, p] of [e.a, e.b].entries())
      for (const sign of [-1, 1]) {
        v.push(
          p.x + (sign * dz * 3) / 69,
          (13 + (sign * crossfall) / 2 + j * climb) / 69,
          p.z - (sign * dx * 3) / 69,
        );
      }
    mesh.setAttribute("position", new Float32BufferAttribute(v, 3));
    const steel = new Details(x0, z0);
    throughArches(steel, {}, mesh, samples);
    return steel.faces.length;
  }
  const cross = {
    x: x0 + (dx * 8) / 69,
    z: z0 + (dz * 8) / 69,
    dx: dz,
    dz: -dx,
    width: 3,
    vergeL: 0,
    vergeR: 0,
  };
  assert.ok(draw(0, 0) > 0);
  assert.equal(draw(0.31, 0), 0);
  assert.equal(draw(0, 12), 0);
  assert.equal(draw(0, 0, [cross]), 0);
  mesh.dispose();
});

test("比謝川大橋の前後の交差点を結び、路面の補間で頂点が増えても横構を維持する", async () => {
  const north = { lon: 127.7472049, lat: 26.3681242, name: "北側交差点" };
  const south = { lon: 127.7485728, lat: 26.3620921, name: "南側交差点" };
  for (const reverse of [false, true]) {
    const c = reverse
      ? { ...bank, from: south, to: north, metres: 220 }
      : { ...crossing, from: north, to: south, metres: 420 };
    await inspectCourse(c, async (ctx) => {
      for (const m of [305, 440, 505, 595, 460]) {
        const t = m / ctx.length;
        await ctx.update(reverse ? 1 - t : t);
        check(ctx, true);
      }
    });
  }
});
