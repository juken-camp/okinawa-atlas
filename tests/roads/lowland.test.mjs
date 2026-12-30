import assert from "node:assert/strict";
import { test } from "node:test";
import { lowerPlain } from "../../drive/roads/lowland.ts";
import table from "../../drive/roads/lowland.json" with { type: "json" };
import { lowlandCuts } from "../../scripts/roads/lowland.mjs";
import { inspectCourse, terrain } from "../../scripts/roads/geometry.mjs";
import {
  baseContact,
  localSurfaces,
} from "../../scripts/roads/branch-contact.mjs";

test("低平地の補正を既存の標高画像、地理院DEMとh1だけから再生成する", () => {
  assert.deepEqual(table, lowlandCuts());
});

test("補正の境界は連続し、圏外・水面・低い基準面を掘らない", () => {
  const [n, rows] = table;
  const [id, dm] = rows[0];
  const i = Math.floor(id / 65536),
    x = i / n,
    z = (id - i * 65536) / n;
  const base = () => 8 / 69;
  assert.equal(lowerPlain(base, new Map()), undefined);
  const cover = new Map();
  for (let a = Math.floor(x) - 1; a <= x + 2; a++)
    for (let b = Math.floor(z) - 1; b <= z + 2; b++)
      cover.set(a * 65536 + b, 0.5);
  const field = lowerPlain(base, cover);
  assert.ok(field);
  assert.ok(Math.abs(field.depth(x, z) - dm * 0.05) < 1e-9);
  assert.ok(
    Math.abs(field.height(x - 1e-6, z) - field.height(x + 1e-6, z)) < 1e-6,
  );
  assert.equal(field.height(x - 8, z), base());
  assert.equal(lowerPlain(() => 0, cover).height(x, z), 0);
  assert.equal(lowerPlain(() => 0.7 / 69, cover).height(x, z), 0.7 / 69);
});

test("沖縄本島南部の低平地で主経路と支路を一緒に下げ、路面の接合を保つ", async () => {
  const course = {
    id: "lowland-drive",
    area: 0,
    mode: "car",
    metres: 331,
    from: { lon: 127.65666961669922, lat: 26.16745586309853, name: "西" },
    to: { lon: 127.66216278076172, lat: 26.16745586309853, name: "東" },
  };
  await inspectCourse(
    course,
    async (ctx) => {
      const m = course.metres,
        t = m / ctx.length;
      await ctx.update(t);
      const { p, batch, route, visible } = localSurfaces(ctx, m, 110);
      const lift = (terrain(0)(p.x, p.z) - ctx.height(p.x, p.z)) * 69;
      assert.ok(lift > 1.5 && lift < 2.5, String(lift));
      assert.ok(
        Math.abs(ctx.g.userData.deck(t) - ctx.height(p.x, p.z)) * 69 < 0.2,
      );
      const position = batch.attributes.position;
      let count = 0;
      for (const arm of batch.userData.arms) {
        for (let k = arm.first; k < arm.last; k++) {
          const j = batch.index.getX(k);
          const x = (position.getX(j) - p.x) * 69,
            z = (position.getZ(j) - p.z) * 69;
          if (x * x + z * z > 100 * 100) continue;
          const top = route(x, z, visible);
          if (top === undefined) continue;
          const gap = top - position.getY(j) * 69;
          assert.ok(gap > 0 && gap < 0.045, String(gap));
          count++;
        }
      }
      assert.ok(count > 100);
      const supported = baseContact(ctx, m, 75);
      assert.ok(supported.length > 30);
      assert.ok(supported.every((q) => q.gap >= -0.025 && q.gap < 0.15));
    },
    { sharedHeight: true, trackArms: true },
  );
});
