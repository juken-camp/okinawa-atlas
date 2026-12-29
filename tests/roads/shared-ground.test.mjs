// This host-adapter experiment has a different baseline from the island
// tiles. Losing the bridge packet must not also discard a loaded terrain
// field. Conversely, with both absent we must get the unmodified island.
import assert from "node:assert/strict";
import test from "node:test";
import {
  terrain,
  fittedTerrain,
  inspectCourse,
} from "../../scripts/roads/geometry.mjs";
import {
  withEarthwork,
  earthworkFor,
} from "../../drive/roads/earthwork-field.ts";
import { entryReport } from "../../scripts/roads/entry-contact.mjs";
import { shoreRoutes } from "../../scripts/roads/shore-routes.mjs";
import { causewayRoutes } from "../../scripts/roads/bridge-routes.mjs";

test("共通地形と路面標高は独立に配信失敗しても経路を変えない", async (t) => {
  const original = process.env.EARTHWORK;
  t.after(() => {
    if (original === undefined) delete process.env.EARTHWORK;
    else process.env.EARTHWORK = original;
  });
  const walk = shoreRoutes().find((r) => r.id === "shore-uruma-walk");
  for (const [c, m] of [
    [walk, 850],
    [causewayRoutes()[0], 1200],
  ]) {
    async function read(shared, grades, together = false) {
      return inspectCourse(
        { ...c, metres: m },
        async ({ at, g, length, height, update, requests }) => {
          await update(m / length);
          const profile = "roads/b2/3503-1737.bin";
          assert.equal(
            requests.includes(profile),
            !together,
            JSON.stringify(requests),
          );
          const { x, z } = at(m / length);
          return {
            length,
            n: g.attributes.position.count,
            x,
            z,
            land: height(x, z) * 69,
            y: g.userData.deck(m / length) * 69,
            marks: g.userData.formations ?? 0,
          };
        },
        {
          offline: grades ? [] : ["roads/b2/"],
          height: shared ? fittedTerrain(c.area, together) : terrain(c.area),
        },
      );
    }
    const original = await read(false, false),
      ground = await read(true, false),
      road = await read(false, true),
      both = await read(true, true),
      coupled = await read(true, false, true);
    const note = JSON.stringify({ id: c.id, original, ground, road, both });
    t.diagnostic(note);
    const track = ({ length, n, x, z }) => [length, n, x, z];
    for (const r of [ground, road, both])
      assert.deepEqual(track(r), track(original));
    assert.deepEqual(
      coupled,
      both,
      "The complete field carries the corresponding road packet",
    );
    assert.equal(original.land, road.land);
    assert.equal(ground.land, both.land);
    assert.equal(original.marks, 0);
    assert.equal(ground.marks, 0);
    assert.ok(road.marks > 0 && both.marks > 0, note);
    assert.ok(original.y < 1, note);
    assert.ok(ground.land > 2.6 && ground.y > 2.6, note);
    assert.ok(road.y > 3.2 && Math.abs(road.y - both.y) < 0.1, note);
  }
  process.env.EARTHWORK = "1";
  const r = await entryReport(walk, [650, 850]);
  assert.ok(r.near > 450 && r.check > 80, JSON.stringify(r));
  assert.equal(r.low + r.high + r.tail, 0);
});

test("共通地形に同梱しても古い道路版・別の行の高さを使わない", async () => {
  const c = causewayRoutes()[0],
    source = earthworkFor(fittedTerrain(c.area));
  const id = "3503-1737";
  const template = source.profiles.get(id);
  assert.ok(template);
  for (const change of [
    (p) => {
      p[1] = "0".repeat(64);
    },
    (p) => {
      p[3][0].rows[0][0]++;
    },
  ]) {
    const packet = structuredClone(template);
    change(packet);
    const sample = (x, z) => source.rise(x, z);
    sample.profile = { id, packet };
    const height = withEarthwork(source.base, [sample]);
    await inspectCourse(
      c,
      async ({ g, update, length, requests }) => {
        await update(511.5 / length);
        assert.equal(g.userData.formations ?? 0, 0);
        assert.equal(g.userData.bridgeCount ?? 0, 0);
        assert.ok(!requests.includes("roads/b2/" + id + ".bin"));
      },
      { height },
    );
  }
  assert.deepEqual(
    earthworkFor(fittedTerrain(c.area)).profiles.get(id),
    template,
  );
});
