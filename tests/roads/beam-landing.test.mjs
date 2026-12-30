import { test } from "node:test";
import assert from "node:assert/strict";
import { BufferGeometry, Float32BufferAttribute } from "three";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { surfaceAt } from "../../scripts/roads/contact.mjs";
import { shoreContact } from "../../scripts/roads/shore-contact.mjs";
import { shoreRoutes } from "../../scripts/roads/shore-routes.mjs";
import { network } from "../../drive/roads/network.ts";
import { soffits } from "../../drive/roads/viaduct.ts";
import { BRIDGE } from "../../drive/street-profile.ts";
const { Details } = await import("../../drive/roads/details.ts");

test("糸満の高架両端と分岐路で桁から着地部まで床版が続く", async () => {
  const c = shoreRoutes().find((r) => r.id === "shore-itoman-walk");
  await inspectCourse({ ...c, metres: 129 }, async (ctx) => {
    for (const [m, count] of [
      [129, 1],
      [932, 2],
    ]) {
      const t = m / ctx.length;
      await ctx.update(t);
      const steel = ctx.scene.getObjectByName("road-steel");
      const gaps = () =>
        shoreContact(ctx, t, 122).open.filter(
          (v) => v[5] > 0.65 && v[4] === null,
        );
      const visible = gaps();
      steel.visible = false;
      const bare = gaps().filter((v) => v[2] < 0.8);
      steel.visible = true;
      assert.ok(bare.length >= count);
      assert.deepEqual(visible, []);
    }
  });
});

function slope({ crossing, walking, opening, island, high, bank, sea } = {}) {
  const line = [7, 0, 0, 0, 84 / 69, BRIDGE];
  const ways = [line];
  if (crossing) ways.push([4, -10 / 69, 11 / 69, 10 / 69, 11 / 69, 0]);
  const graph = network(ways),
    e = graph.links.get(line);
  const masks = new Uint8Array(1 + Math.ceil(e.metres / 7.2));
  if (opening) masks[2] = 1;
  const batch = new Details(0, 0);
  const path = walking ? [{ x: 0, z: 11 / 69, width: 2 }] : [];
  const level = (m) =>
    Math.max(
      0.066,
      Math.min(6.5, (Math.min(m, 84 - m) - 8) * (high ? 0.7 : 0.11) + 0.066),
    );
  const z0 = sea ? 0 : 3;
  soffits(
    batch,
    graph,
    e,
    path,
    (x, z) =>
      island && Math.abs(z * 69 - 42) < 8
        ? (level(z * 69) + z0 - 0.066) / 69
        : (z0 + (bank ? 69 * x * 0.21 : 0)) / 69,
    (x, z) => z0 + level(z * 69),
    masks,
  );
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(batch.position, 3));
  g.setIndex(batch.faces);
  return surfaceAt(g, 0, 0, 0, 0, 120, 1);
}

test("両方向とも支承・高欄を増設せず路面直下だけで接地する", () => {
  const bottom = slope();
  for (const m of [11, 73]) {
    const h = bottom(0, m);
    assert.ok(h > 3.2 && h < 3.39);
    assert.equal(bottom(3.8, m), undefined);
  }
});

test("下道、徒歩経路、高欄の開口、急な谷、桁途中の地山を塞がない", () => {
  for (const field of ["crossing", "walking", "opening", "high"])
    assert.equal(slope({ [field]: true })(0, 11), undefined, field);
  const middle = slope({ island: true });
  for (const m of [33, 42, 51]) assert.equal(middle(0, m), undefined);
});

test("中心だけが地面に着く横斜面や水上には床版を延ばさない", () => {
  for (const field of ["bank", "sea"])
    assert.equal(slope({ [field]: true })(0, 11), undefined, field);
});
