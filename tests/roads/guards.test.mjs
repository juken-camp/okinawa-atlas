import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { test } from "node:test";
import { segment, runModel } from "../../scripts/roads/model.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { barrierRoutes } from "../../scripts/roads/barrier-routes.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";

function decoded(f) {
  return JSON.parse(gunzipSync(readFileSync(f)));
}
test("全134線分について既存の防護柵の同じ向き・両端を復元できる", () => {
  let found = 0,
    pages = 0;
  for (const f of readdirSync("public/roads/v2")) {
    const packet = decoded("public/roads/v2/" + f);
    if (!packet[6].length) continue;
    const [x, z] = f.slice(0, -4).split("-").map(Number);
    const rails = decoded("public/wayside/" + f)
      .filter((row) => row[0] === "rail")
      .map((row) => row.slice(1));
    const keys = packet[6].map((row) =>
      row.map(
        (v, i) =>
          Math.round(((i % 2 ? z - 1736 : x - 3504) * 128 + v / 1024) * 690) /
          10,
      ),
    );
    assert.deepEqual(keys.sort(), rails.sort());
    pages++;
    found += keys.length;
  }
  assert.equal(found, 134);
  assert.equal(pages, 3);
});
const line = (z, a = -22, b = 22) =>
  [a, z, b, z].map((p) => Math.round((64 + p / 69) * 1024));
function run(rails, inspect, { bits = 64, extra = [], ...options } = {}) {
  return runModel({
    rows: [
      segment(6, -45, 0, 0, 0, bits),
      segment(6, 0, 0, 45, 0, bits),
      ...extra,
    ],
    details: [[], [], [], rails],
    withRibbon: true,
    ...options,
    inspect: ({ g, scene, ...rest }) => {
      const mesh = scene.getObjectByName("road-details");
      inspect({
        report: g.userData.guards,
        mesh,
        walls: mesh.userData.walkWalls,
        ...rest,
      });
    },
  });
}
test("地図上の鋼板が既存の支柱の位置に合い、散策の境界になる", async () => {
  for (const sign of [-1, 1])
    await run([line(5 * sign)], ({ report, walls, mesh }) => {
      assert.ok(report.metres > 42 && report.metres < 45);
      assert.equal(report.posts, 20);
      assert.equal(report.returns, 2);
      assert.ok(walls.length >= 4);
      assert.ok(report.triangles > 200 && report.triangles < 2100);
      const g = mesh.geometry;
      for (let j = 0; j < g.attributes.position.count; j++)
        for (let k = 0; k < 3; k++)
          assert.ok(Number.isFinite(g.attributes.position.getComponent(j, k)));
      for (let i = 1; i < walls.length; i += 2)
        assert.ok(Math.abs((walls[i] - 64) * 69 - 5 * sign) < 0.4);
    });
});
test("車道内・トンネル・橋・切れたデータでは防護板も壁も足さない", async () => {
  for (const [list, options] of [
    [[line(2.8)], {}],
    [[line(4.6)], { bits: 64 | BRIDGE }],
    [[], {}],
    [[line(5)], { offline: ["roads/v2"] }],
  ]) {
    await run(list, ({ report }) => assert.equal(report.metres, 0), options);
  }
  await runModel({
    withRibbon: true,
    rows: [segment(16, -45, 0, 45, 0, 64)],
    details: [[], [], [], [line(5)]],
    inspect: ({ g }) => assert.equal(g.userData.guards.metres, 0),
  });
});
test("支路があれば防護柵の描画と当たり判定の両方を切る", async () => {
  await run(
    [line(-5)],
    ({ report, walls }) => {
      assert.ok(report.metres > 15 && report.metres < 39);
      for (let i = 0; i < walls.length; i += 4) {
        const s = (walls[i] - 64) * 69,
          t = (walls[i + 2] - 64) * 69;
        assert.ok(s * t > 0 && Math.min(Math.abs(s), Math.abs(t)) >= 2.5);
      }
    },
    { extra: [segment(5, 0, 0, 0, -32)] },
  );
});
test("実在する西原の防護柵を往復と徒歩で比較", async () => {
  const result = [];
  for (const c of barrierRoutes().filter((c) =>
    c.id.startsWith("rail-west-"),
  )) {
    await inspectCourse(c, ({ g, scene }) => {
      const report = g.userData.guards;
      assert.ok(report.metres > 185 && report.metres < 220);
      assert.ok(
        scene.getObjectByName("road-details").userData.walkWalls.length,
      );
      result.push(report.metres);
    });
  }
  assert.ok(Math.max(...result) - Math.min(...result) < 3);
});
