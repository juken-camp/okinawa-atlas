import { test } from "node:test";
import assert from "node:assert/strict";
import { approachRoutes } from "../../scripts/roads/approach-routes.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import {
  baseContact,
  localSurfaces,
} from "../../scripts/roads/branch-contact.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";
import { centre, runModel, segment } from "../../scripts/roads/model.mjs";

// A ray that stops at the first supporting face can miss an entire
// roadbed suspended above the final ground. Intersect both surfaces
// beneath the same station, using the actual post-grade triangles.
function throughBed(ctx, metres) {
  const { g, length, scene } = ctx;
  const local = localSurfaces(ctx, metres, 81);
  const work = scene.getObjectByName("road-details");
  const body = work.geometry.attributes.position;
  const { position, roadWidth, vergeM } = g.attributes;
  const n = position.count / 2 - 1;
  let checked = 0,
    deep = 0;
  const gaps = [];
  for (
    let k = Math.ceil(((metres - 58) * n) / length);
    (k * length) / n <= metres + 58;
    k++
  ) {
    if (g.userData.under[k] || g.userData.tags[k] & BRIDGE) continue;
    const a = 2 * k,
      b = a + 1;
    const x = (0.5 * (position.getX(a) + position.getX(b)) - local.p.x) * 69;
    const z = (0.5 * (position.getZ(a) + position.getZ(b)) - local.p.z) * 69;
    const dx = position.getX(b) - position.getX(a),
      dz = position.getZ(b) - position.getZ(a);
    const d = Math.hypot(dx, dz);
    const width = 0.5 * roadWidth.getX(a);
    const left = Math.min(8.4, width + vergeM.getY(a)) - 0.16;
    const right = Math.min(8.4, width + vergeM.getX(a)) - 0.16;
    for (const q of [-right, 0, left]) {
      const u = x + (dx * q) / d,
        v = z + (dz * q) / d;
      const h = local.route(u, v, local.visible);
      if (h == null) continue;
      const soil = local.ground(u, v);
      checked++;
      if (h - soil <= 0.65) continue;
      deep++;
      let bottom = Infinity;
      local.details(u, v, (i, j, l, r, s, t) => {
        const y = body.getY(i) * r + body.getY(j) * s + body.getY(l) * t;
        bottom = Math.min(bottom, 69 * (work.position.y + work.scale.y * y));
        return false;
      });
      const gap = local.base(u, v, h, soil);
      if (gap > 0.27 || bottom - soil > 0.25)
        gaps.push({ m: Math.round((k * length) / n), q, h, soil, gap, bottom });
    }
  }
  return { checked, deep, gaps };
}

for (const [id, m] of [
  ["omoto", 440],
  ["central", 405],
  ["takuji", 495],
]) {
  test(
    "the dry approach and its graded turns meet the ground at " + id,
    async () => {
      const course = approachRoutes().find((r) => r.id === "approach-" + id);
      await inspectCourse(
        { ...course, metres: 0 },
        async (ctx) => {
          for (let s = 45; s < m; s += 90) await ctx.update(s / ctx.length);
          await ctx.update(m / ctx.length);
          const { checked, deep, gaps } = throughBed(ctx, m);
          assert.ok(
            checked > 180 && deep > 35,
            JSON.stringify({ checked, deep }),
          );
          assert.equal(gaps.length, 0, JSON.stringify(gaps.slice(0, 2)));
          const turns = baseContact(ctx, m, 52);
          if (id === "central")
            assert.ok(
              turns.some((p) => p.h - p.soil > 5),
              "high side turn covered",
            );
          const open = turns.filter((p) => p.gap > 0.27);
          assert.equal(open.length, 0, JSON.stringify(open.slice(0, 2)));
        },
        { trackArms: true, sharedHeight: true },
      );
    },
  );
}

test("deep shoulders require dry toes, a ground road and limited centre clearance", async () => {
  const run = ({ pitch = 1.08, elevation = 16, kind = 5, layer = 0 } = {}) =>
    runModel({
      rows: [segment(kind, -45, 0, 45, 0)],
      details: layer ? [[[0, 0, 0, 0, 0, 0, 0, layer]], [], [], []] : undefined,
      height: (_, z) => Math.max(0, elevation / 69 + (z - centre) * pitch),
      withRibbon: true,
      inspect: ({ g }) => g.userData.slabPieces,
    });
  assert.ok((await run()) > 50);
  for (const input of [
    { pitch: 2 },
    { elevation: 7 },
    { layer: 1 },
    { layer: -1 },
    { kind: 15 },
  ])
    assert.equal(await run(input), 0, JSON.stringify(input));
});
