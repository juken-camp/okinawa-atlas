import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { channelRoutes } from "../../scripts/roads/channel-routes.mjs";
import { bridgeRoutes } from "../../scripts/roads/bridge-routes.mjs";

// Depth relative to the fixed top of each section, in bridge metres.
function profile(scene) {
  const { position: p, uv } =
    scene.getObjectByName("road-details").geometry.attributes;
  const rows = [];
  for (let i = 0; i < p.count; i++) {
    if (uv.getY(i) >= 0 || uv.getY(i) <= -0.5) continue;
    const m = uv.getX(i);
    assert.equal(m, uv.getX(i + 7));
    const d = p.getY(i + 3) - p.getY(i);
    assert.ok(Math.abs(d - (p.getY(i + 4) - p.getY(i + 7))) < 0.0001);
    rows.push({ m, d });
    i += 7;
  }
  return rows;
}

for (const [route, tile, way] of [
  [
    channelRoutes().find((c) => c.id === "channel-geruma-walk"),
    "3496-1739",
    123891237,
  ],
  [
    bridgeRoutes().find((c) => c.id === "bridge-kurima-walk-rev"),
    "3473-1757",
    168599927,
  ],
  [
    bridgeRoutes().find((c) => c.id === "bridge-hamahiga-car"),
    "3503-1737",
    481271028,
  ],
]) {
  test(
    route.id + " の長い支間の両端で、桁下が途切れず橋脚に向かって厚くなる",
    async () => {
      const data = JSON.parse(
        gunzipSync(readFileSync("public/roads/b2/" + tile + ".bin")),
      );
      const { supports, bearings } = data[3].find((s) => s.way === way);
      const longest = Math.max(...supports);
      const left = supports
        .slice(0, supports.indexOf(longest))
        .reduce((k, d) => k + d, bearings?.[0] ?? 0);
      const right = left + longest;
      await inspectCourse(route, ({ scene }) => {
        const rows = profile(scene);
        const a = rows.findIndex((r) => Math.abs(r.m - left) < 0.001),
          b = rows.findIndex((r) => Math.abs(r.m - right) < 0.001);
        assert.ok(a > 0 && b > a + 4 && b < rows.length - 1);
        const span = rows.slice(a, b + 1);
        const centre = Math.min(...span.map((r) => r.d));
        const dz = rows
          .slice(1)
          .map(({ m, d }, i) => Math.abs((d - rows[i].d) / (m - rows[i].m)));
        assert.ok(
          Math.max(...dz) < 0.13,
          "maximum change in depth per metre " + Math.max(...dz),
        );
        assert.ok(Math.abs(rows[a].d - rows[b].d) < 0.01);
        assert.ok(Math.min(rows[a].d, rows[b].d) - centre > 0.6);
      });
    },
  );
}
