import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { surfaceAt } from "../../scripts/roads/contact.mjs";
import { throughRoutes } from "../../scripts/roads/tunnel-routes.mjs";
import { shoreContact } from "../../scripts/roads/shore-contact.mjs";

const c = throughRoutes().find((s) => s.id === "coast-walk-rev");
for (const [m, n] of [
  [580, 31],
  [5730, 16],
  [12480, 28],
]) {
  test("国頭の切土で壁の下端から地面まで支持がある " + m + " m", async () => {
    await inspectCourse({ ...c, metres: m }, async (ctx) => {
      const t = m / ctx.length;
      await ctx.update(t);
      const r = shoreContact(ctx, t);
      assert.equal(
        r.unsupported.length,
        0,
        JSON.stringify(r.unsupported.slice(0, 2)),
      );
      // Two of the original 28 voids at the last portal close with
      // soil alone: the narrower asphalt also narrows the excavation.
      // Keep both original probes; require direct contact with soil.
      let buried = 0;
      if (m === 12480)
        for (const [u, v] of [
          [39.505, 72.496],
          [43.494, 73.466],
        ]) {
          const below = r.walls.filter(([x, z]) => x === u && z === v);
          assert.ok(
            below.length > 0 && below.every((a) => a[2] <= 0),
            JSON.stringify(below),
          );
          buried++;
        }
      assert.ok(
        r.supported.length + buried >= n,
        String(r.supported.length + buried),
      );
      // Negative control: the building geometry and road cut are unchanged.
      const obj = ctx.scene.getObjectByName("road-details");
      obj.visible = false;
      const absent = shoreContact(ctx, t);
      assert.deepEqual(absent.walls, r.walls);
      assert.deepEqual(absent.unsupported, r.supported);
    });
  });
}

test("国頭で推定幅の横道が擁壁を通り抜けない", async () => {
  const m = 12480;
  await inspectCourse({ ...c, metres: m }, async (ctx) => {
    const t = m / ctx.length;
    await ctx.update(t);
    const p = ctx.at(t);
    const mesh = ctx.scene.children.find(
      (o) => o.geometry?.attributes.carriage,
    );
    const read = surfaceAt(mesh.geometry, p.x, p.z);
    const samples = shoreContact(ctx, t).walls.filter(
      ([x, z]) => x >= 30 && x <= 37.5 && z >= 67 && z <= 67.4,
    );
    assert.ok(samples.length >= 5);
    for (const [x, z] of samples)
      assert.equal(read(x, z), undefined, JSON.stringify([x, z, read(x, z)]));
    // Leave an opening for the actual street alongside the wall.
    assert.ok(
      Number.isFinite(read(33.94, 65.0)) || Number.isFinite(read(33.94, 69.4)),
    );
  });
});
