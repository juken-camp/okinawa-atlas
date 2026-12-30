import test from "node:test";
import assert from "node:assert/strict";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import {
  bridgeRoutes,
  causewayRoutes,
} from "../../scripts/roads/bridge-routes.mjs";
import { channelRoutes } from "../../scripts/roads/channel-routes.mjs";

const girder = (uv, i) => uv.getY(i) < 0 && uv.getY(i) > -0.5;

function sections(scene, n) {
  const mesh = scene.getObjectByName("road-details");
  const {
    index,
    attributes: { position: p, uv },
  } = mesh.geometry;
  const steel = scene.getObjectByName("road-steel");
  assert.equal(steel.material, mesh.material);
  const s = steel.geometry.attributes.uv;
  for (let i = 0; i < s.count; i++) assert.equal(girder(s, i), false);
  for (let j = 0; j < index.count; j += 3) {
    const marked = girder(uv, index.getX(j));
    assert.equal(girder(uv, index.getX(j + 1)), marked);
    assert.equal(girder(uv, index.getX(j + 2)), marked);
  }
  const rows = [];
  for (let i = 0; i < p.count; i++) {
    if (!girder(uv, i)) continue;
    const m = uv.getX(i),
      h = p.getY(i + 2);
    const row = [];
    for (let j = i; j < i + n; j++) {
      assert.ok(girder(uv, j));
      assert.equal(uv.getX(j), m);
      assert.ok(Math.abs(-16 * uv.getY(j) - 1 - (h - p.getY(j))) < 0.00001);
      row.push([
        m,
        uv.getY(j),
        p.getX(j) + mesh.position.x * 69,
        p.getY(j),
        p.getZ(j) + mesh.position.z * 69,
      ]);
    }
    assert.ok(row[1][1] < row[2][1] && row[2][1] < row[3][1]);
    assert.equal(row[1][1], row[n - 2][1]);
    assert.equal(row[2][1], row[n - 3][1]);
    rows.push(row);
    i += n - 1;
  }
  assert.ok(rows.length > 10);
  return rows;
}

test("慶留間橋の箱桁は対岸と橋上の逆向き経路で同じ高さと測点を使い、歩道や鋼材へ混ざらない", async () => {
  let reference;
  for (const c of [
    channelRoutes().find((c) => c.id === "channel-geruma-walk"),
    bridgeRoutes().find((c) => c.id === "bridge-geruma-car-rev"),
  ]) {
    await inspectCourse(c, async ({ scene, update, length }) => {
      for (const m of [c.metres, 5, c.metres]) {
        await update(m / length);
        const rows = sections(scene, 8);
        assert.ok(rows.every(([v]) => v[0] >= 6 && v[0] <= 246));
        assert.equal(rows[0][0][0], 6);
        assert.equal(rows.at(-1)[0][0], 246);
        const values = rows.flat(2);
        if (reference) {
          assert.equal(values.length, reference.length);
          for (const [i, val] of values.entries())
            assert.ok(Math.abs(reference[i] - val) < 0.001);
        }
        reference = values;
      }
    });
  }
});

test("対向車線が別の海中道路でも一つの箱桁の両側を同じ尺度で仕上げる", async () => {
  await inspectCourse(causewayRoutes()[0], ({ scene }) => sections(scene, 10));
});
