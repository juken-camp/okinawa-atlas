import { BRIDGE } from "../../drive/street-profile.ts";
import { joinBanks } from "../../drive/roads/bank-gaps.ts";
import { network } from "../../drive/roads/network.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectCourse, terrain } from "../../scripts/roads/geometry.mjs";
import { localSurfaces } from "../../scripts/roads/branch-contact.mjs";
import { shoreRoutes } from "../../scripts/roads/shore-routes.mjs";
import { throughRoutes } from "../../scripts/roads/tunnel-routes.mjs";

function trace(ctx, m) {
  const { p, ground, base, route, visible, details } = localSurfaces(
    ctx,
    m,
    126,
  );
  const body = ctx.scene.getObjectByName("road-details");
  const pos = body.geometry.attributes.position;
  let deep = 0,
    open = 0,
    high = 0,
    maxGap = 0,
    maxFoot = 0;
  const { position: a, roadWidth } = ctx.g.attributes;
  for (let k = 0; k < a.count; k += 2) {
    const station = (ctx.length * k) / (a.count - 2);
    if (Math.abs(station - m) > 82) continue;
    const dx = a.getX(k) - a.getX(k + 1),
      dz = a.getZ(k) - a.getZ(k + 1);
    const x = 69 * ((a.getX(k) + a.getX(k + 1)) / 2 - p.x),
      z = 69 * ((a.getZ(k) + a.getZ(k + 1)) / 2 - p.z);
    for (const f of [-0.35, 0, 0.35]) {
      const d = (f * roadWidth.getX(k)) / Math.hypot(dx, dz);
      const u = x + d * dx,
        v = z + d * dz;
      const y = route(u, v, visible),
        soil = ground(u, v);
      if (y == null || y - soil < 4) continue;
      deep++;
      const gap = base(u, v, y, soil);
      let low = Infinity;
      details(u, v, (i, j, k, a, b, c) => {
        const h =
          69 *
          (body.position.y +
            body.scale.y *
              (pos.getY(i) * a + pos.getY(j) * b + pos.getY(k) * c));
        if (h < y + 0.004) low = Math.min(low, h);
        return false;
      });
      if (gap > 0.19) open++;
      if (low > soil + 0.25) high++;
      maxGap = Math.max(maxGap, gap);
      maxFoot = Math.max(maxFoot, low - soil);
    }
  }
  return { deep, open, high, maxGap, maxFoot };
}
const pool = [...shoreRoutes(), ...throughRoutes()];
for (const [id, m, shared, minimum] of [
  ["shore-tokashiki-walk", 1205, true, 140],
  ["coast-walk-rev", 5898, false, 55],
]) {
  test(
    id + " の山道・海岸道路で両側の路床から地表まで支持をつなぐ",
    async () => {
      const c = pool.find((q) => q.id === id);
      await inspectCourse(
        { ...c, metres: m - 100 },
        async (ctx) => {
          for (const d of [-100, 0, 100, 0]) {
            await ctx.update((m + d) / ctx.length);
            if (d) continue;
            const q = trace(ctx, m);
            assert.ok(q.deep >= minimum, JSON.stringify(q));
            assert.equal(q.open, 0, JSON.stringify(q));
            assert.equal(q.high, 0, JSON.stringify(q));
          }
        },
        shared ? { sharedHeight: true } : { height: terrain(c.area) },
      );
    },
  );
}

function pocket(obstacle) {
  const line = (x, z, u, v, bits = 0) => [
    3,
    x / 69,
    z / 69,
    u / 69,
    v / 69,
    bits,
  ];
  const main = line(-20, 0, 62, 0, obstacle === "bridge" ? BRIDGE : 0);
  const bypass = line(-20, 1, 62, 1);
  const crossing = line(12, -12, 12, 12);
  const rows = [line(-40, 0, -20, 0), main, line(62, 0, 82, 0)];
  if (obstacle === "road") rows.push(crossing);
  if (obstacle === "parallel") rows.push(line(-20, 5, 62, 5));
  if (obstacle === "fork") rows.push(line(62, 0, 62, 10));
  const graph = network(rows);
  const foot = obstacle === "path" ? network([crossing]) : undefined;
  const e = graph.links.get(main);
  const detached = network([
    line(-40, 1, -20, 1),
    bypass,
    line(62, 1, 82, 1),
  ]).links.get(bypass);
  if (obstacle === "layer") e.detail = { layer: 1 };
  if (obstacle === "registered") e.structure = {};
  if (obstacle === "fill") e.fill = {};
  const n = 25;
  const samples = Array.from({ length: n }, (_, i) => ({
    index: i,
    x: obstacle === "return" && i === 21 ? 5 / 69 : (3 + 1.5 * i) / 69,
    z: 0,
    m: obstacle === "long" ? 6 * i : 1.5 * i,
    nx: obstacle === "bend" && i === 8 ? 1 : 0,
    nz: -1,
    width: 3,
    vergeL: 0.38,
    vergeR: 0.38,
    link: obstacle === "jump" && i > 9 ? detached : e,
    bits: e.bits,
  }));
  const under = new Uint8Array(n);
  if (obstacle === "tunnel") under[15] = 1;
  const soil = new Float32Array(n);
  soil[0] = 3.8;
  if (obstacle !== "unbounded") soil[n - 1] = 3.9;
  const levels = Array.from(soil);
  joinBanks(
    {
      graph,
      paths: foot,
      under,
      sea: () => (obstacle === "wet" ? -7 : -80),
      walls: obstacle === "lot" ? [[21 / 69, -12 / 69, 21 / 69, 12 / 69]] : [],
    },
    samples,
    (s) => 26 - s.m * (obstacle === "flat" ? 0.006 : 0.1),
    soil,
    levels,
    (s) => (obstacle === "dry toe missing" && s.index === 12 ? 0 : 5),
  );
  return levels.slice(1, n - 1);
}
test("両端に路床がある同じ地上道だけをつなぎ、障害のある区間は全体を保留する", () => {
  assert.ok(pocket().every((v) => v === 5));
  for (const obstacle of [
    "road",
    "path",
    "lot",
    "parallel",
    "fork",
    "flat",
    "long",
    "tunnel",
    "wet",
    "bend",
    "unbounded",
    "dry toe missing",
    "layer",
    "registered",
    "fill",
    "bridge",
    "jump",
    "return",
  ])
    assert.ok(
      pocket(obstacle).every((v) => v === 0),
      obstacle,
    );
});
