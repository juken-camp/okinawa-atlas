import { test } from "node:test";
import assert from "node:assert/strict";
import {
  roadApproaches,
  roadEnds,
} from "../../scripts/roads/short-road-check.mjs";
import { beyondTip, pairedEnds } from "../../scripts/roads/deck-extension.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
async function crosses(t, reverse, reach) {
  const { side, short } = t;
  const q = reverse ? { ...short, from: short.to, to: short.from } : short;
  await inspectCourse(
    q,
    async (ctx) => {
      const end = +((side === "from") !== reverse);
      let last;
      for (const f of [end, 1 - end, end]) {
        await ctx.update(f);
        const x = beyondTip(ctx, t, reverse, reach);
        assert.equal(x.n, reach * 24);
        assert.ok(x.active > 1, JSON.stringify(x));
        assert.equal(
          x.earth + x.missing + x.above + x.loose,
          0,
          JSON.stringify(x),
        );
        assert.ok(x.step < 0.03 && x.peak < 0.012, JSON.stringify(x));
        const v = x.stripe;
        assert.equal(v.n, 6);
        assert.equal(v.bad + v.missing + v.unmarked, 0, JSON.stringify(v));
        if (!t.key) assert.equal(v.close, 0, JSON.stringify(v));
        if (last) assert.deepEqual(x, last);
        last = x;
      }
    },
    { sharedHeight: reverse },
  );
}
for (const [key, side, d] of [
  ["aka", "from", 5],
  ["warumi", "from", 28],
  ["kouri", "to", 28],
  ["geruma", "to", 63],
  ["irabu", "from", 63],
]) {
  const c = roadApproaches().find((c) => c.id === "bridge-" + key + "-car");
  for (const reverse of [false, true])
    test(
      c.id +
        " " +
        d +
        "mの先も床版を渡し桁下に土を残さない " +
        (reverse ? "復" : "往"),
      async () => {
        const t = roadEnds(c, [-d], 24).find((t) => t.side === side);
        await crosses(t, reverse, 96);
      },
    );
}
test("上下線別の海中道路の車・徒歩で、経路外の同じ側の床版を欠かさない", async () => {
  let n = 0;
  for (const t of pairedEnds()) {
    if (t.d !== -35) continue;
    assert.ok(t.gap < 0.5);
    await crosses(t, false, t.reach);
    n++;
  }
  assert.equal(n, 16);
});

function checkRails(ctx, end) {
  const walls = ctx.scene.getObjectByName("road-details").userData.walkWalls;
  const p = ctx.at(end),
    axis = ctx
      .at(end ? 1 : 0.02)
      .sub(ctx.at(end ? 0.98 : 0))
      .normalize();
  const along = (i) =>
    ((walls[i] - p.x) * axis.x + (walls[i + 1] - p.z) * axis.z) * 69;
  const lateral = (i) =>
    ((walls[i] - p.x) * axis.z - (walls[i + 1] - p.z) * axis.x) * 69;
  for (const d of [2, 8, 18]) {
    const at = end ? d : -d;
    const sides = new Set();
    for (let i = 0; i < walls.length; i += 4) {
      const a = along(i),
        b = along(i + 2);
      if ((a - at) * (b - at) > 0 || a === b) continue;
      const r =
        lateral(i) + ((at - a) / (b - a)) * (lateral(i + 2) - lateral(i));
      if (Math.abs(r) > 9) continue;
      assert.ok(Math.abs(r) > 3.1);
      sides.add(Math.sign(r));
    }
    assert.equal(sides.size, 2, "missing rail at " + at);
  }
}
for (const mode of ["car", "walk"])
  test(
    "古宇利大橋の中で発着する短い区間の前後にも床版と高欄をつなぐ " + mode,
    async () => {
      const c = roadApproaches().find((c) => c.id === "bridge-kouri-car");
      const [a, b] = roadEnds(c, [-127, -163], 24).filter(
        (t) => t.side === "from",
      );
      const q = { ...a.short, from: a.short.to, to: b.short.to, mode };
      await inspectCourse(q, async (ctx) => {
        assert.ok(ctx.length > 34 && ctx.length < 38);
        for (const end of [0, 1]) {
          await ctx.update(end);
          const t = end ? b : { ...a, side: "to", sign: -1, d: -a.d };
          const x = beyondTip(ctx, t);
          assert.equal(x.n, 2304);
          assert.equal(
            x.earth + x.missing + x.above + x.loose,
            0,
            JSON.stringify(x),
          );
          assert.ok(x.step < 0.03 && x.peak < 0.012, JSON.stringify(x));
          assert.equal(
            x.stripe.bad +
              x.stripe.unmarked +
              x.stripe.missing +
              x.stripe.close,
            0,
          );
          if (mode === "walk") checkRails(ctx, end);
        }
      });
    },
  );

test("端が橋台に近い場合も経路と図面のずれを対岸側へ持ち越さない", async () => {
  const { tailShift } = await import("../../drive/roads/deck-tail.ts");
  const span = {
    line: [
      [0, 0, 0],
      [0, 128, 69],
    ],
    grade: [
      [0, 4, 0],
      [69, 4, 0],
    ],
  };
  for (const [index, along, m] of [
    [0, true, 0.35],
    [12, false, 0.35],
    [0, false, 68.65],
    [12, true, 68.65],
  ]) {
    const q = tailShift({
      x: 0.2 / 69,
      z: m / 69,
      index,
      span: { span, m, along },
    });
    assert.equal(q.weight(m), 1);
    assert.ok(Math.abs(q.dx * 69 - 0.2) < 1e-6);
    assert.equal(q.weight(m < 1 ? 0 : 69), 0);
  }
});
