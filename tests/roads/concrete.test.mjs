import test from "node:test";
import assert from "node:assert/strict";
import { surfaceRoutes } from "../../scripts/roads/surface-routes.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { runModel, segment } from "../../scripts/roads/model.mjs";

function report(g, scene) {
  const { paving, uv } = g.attributes;
  const branches = scene.children.find(
    (x) => x.geometry?.attributes.carriage,
  ).geometry;
  const { markings } = branches.attributes;
  let tagged = 0,
    misread = 0,
    count = 0,
    stamped = 0;
  for (let i = 0; i < uv.count; i += 2) if (paving.getW(i) === 1) count++;
  for (const { e, first, last } of branches.userData.arms) {
    if (e.detail?.concrete) tagged++;
    for (let i = first; i < last; i++) {
      const bits = markings.getW(branches.index.getX(i));
      if (bits >= 4) stamped++;
      if (
        Math.floor(bits / 4) !== (e.detail?.concrete ?? 0) ||
        bits % 4 !== (e.detail?.paint ?? 0)
      )
        misread++;
    }
  }
  return { n: uv.count / 2, count, tagged, stamped, misread };
}

test("石嶺と宮古島のコンクリート路面を経路側と周囲で同じように読む", async (t) => {
  const rows = [];
  for (const c of surfaceRoutes()) {
    const r = await inspectCourse(c, ({ g, scene }) => report(g, scene), {
      trackArms: true,
    });
    t.diagnostic(JSON.stringify({ id: c.id, ...r }));
    rows.push(r);
  }
  for (const r of rows) {
    assert.ok(r.count >= r.n * 0.96);
    assert.ok(r.tagged >= 1);
    assert.equal(r.misread, 0);
    assert.ok(r.stamped > 0);
  }
});

test("車線の無標示指定を維持し、補足が欠けた場合にコンクリートを推定しない", async () => {
  for (const concrete of [0, 1]) {
    await runModel({
      rows: [segment(6, -45, 0, 45, 0, 64)],
      withRibbon: true,
      trackArms: true,
      details: concrete ? [[[0, 0, 0, 0, 0, 1, 1]], [], [], []] : undefined,
      inspect: ({ g, scene }) => {
        const { count, n, stamped, misread } = report(g, scene);
        assert.equal(misread, 0);
        assert.equal(stamped > 0, !!concrete);
        assert.equal(count, concrete ? n : 0);
        assert.equal(g.attributes.paving.getZ(60) % 4, concrete ? 1 : 0);
      },
    });
  }
});
