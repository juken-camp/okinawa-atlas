import { test } from "node:test";
import assert from "node:assert/strict";
import { courses } from "../../scripts/roads/courses.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { curveShift } from "../../scripts/roads/curve-sample.mjs";
import { cornerCode, softCorners } from "../../drive/roads/soft-corners.ts";
import {
  ROAD_CLASS,
  AREA,
  WIDTH,
  SIDE,
  LANE_COUNT,
  FOOT,
} from "../../drive/roads/width.ts";
import { BRIDGE, ONE_WAY, UNPAVED } from "../../drive/street-profile.ts";
function measure({ g, at, length }, side) {
  const {
    vergeM: lip,
    roadWidth: w,
    offsetM: o,
    crossAxis: n,
    uv,
  } = g.attributes;
  const count = uv.count / 2 - 1;
  const points = [];
  let span = 0,
    moved = 0;
  const first = Math.ceil((1255 * count) / length),
    last = Math.floor((1277 * count) / length);
  for (let i = first; i < last; i++) {
    const a = at(i / count),
      b = at((i + 1) / count);
    const j = i * 2,
      k = j + 2;
    const code = lip.getZ(k);
    assert.equal(lip.getZ(k + 1), code);
    const radius = (q) =>
      side
        ? side *
          (w.getX(q) * 0.5 + (side < 0 ? lip.getX(q) : lip.getY(q)) - 0.08)
        : o.getX(q);
    if (code < 0) moved++;
    for (let l = 0; l < 30; l++) {
      const t = l / 30;
      const blend = (x, y) => x * (1 - t) + y * t;
      const d = curveShift(code, t, side);
      const r = blend(radius(j), radius(k)) + (side || 1) * d;
      const x = 69 * blend(a.x, b.x) + blend(n.getX(j), n.getX(k)) * r;
      const z = 69 * blend(a.z, b.z) + blend(n.getY(j), n.getY(k)) * r;
      if (!side) assert.ok(r > 0.012 && r < 1);
      points.push({ x, z });
      span = Math.max(span, Math.abs(d));
    }
  }
  const peak = (step) => {
    let val = 0;
    for (let i = step; i + step < points.length; i += step) {
      const a = points[i - step],
        b = points[i],
        c = points[i + step];
      const x = b.x - a.x,
        z = b.z - a.z,
        u = c.x - b.x,
        v = c.z - b.z;
      val = Math.max(
        val,
        (Math.abs(Math.atan2(x * v - z * u, x * u + z * v)) * 180) / Math.PI,
      );
    }
    return val;
  };
  return { side, step: peak(1), quarter: peak(5), span, moved };
}
test("波上宮前の推定狭路で舗装境界と案内の折れを分散する", async () => {
  const c = courses.find((q) => q.id === "naha");
  await inspectCourse({ ...c, metres: 1264 }, async (ctx) => {
    const check = () => {
      const result = [-1, 1, 0].map((side) => measure(ctx, side));
      for (const p of result) {
        assert.ok(p.step < (p.side ? 18 : 8), JSON.stringify(result));
        assert.ok(p.quarter < (p.side ? 52 : 22), JSON.stringify(result));
        assert.ok(p.span <= (p.side ? 0.0625 : 0.219), JSON.stringify(result));
        assert.ok(p.moved >= 4, JSON.stringify(result));
      }
      return result;
    };
    const first = check();
    for (const d of [-140, 0]) await ctx.update((1264 + d) / ctx.length);
    assert.deepEqual(check(), first);
  });
});

function example(obstacle) {
  const n = () => ({ links: [] });
  const tip = n();
  const p = { a: n(), b: tip, kind: 3 },
    q = { a: tip, b: n(), kind: 3 };
  tip.links.push(p, q);
  if (obstacle === "fork") tip.links.push({});
  if (obstacle === "jump") q.a = n();
  if (obstacle === "structure") q.structure = {};
  if (obstacle === "bank") p.fill = {};
  if (obstacle === "mark") p.detail = { paint: 2 };
  if (obstacle === "layer") q.detail = { layer: 1 };
  const samples = [
    [-1.4, -0.5],
    [0, 0],
    [1.3, -0.7],
  ].map(([x, z], index) => ({
    index,
    x: x / 69,
    z: z / 69,
    nx: 0,
    nz: -1,
    width: 3,
    vergeL: 0.51,
    vergeR: 0.51,
    bits: 0,
    offset: 0.41,
    link: index === 2 ? q : p,
    forward: true,
    sideL: 0,
    sideR: 0,
    paveL: 0,
    paveR: 0,
    left: 0,
    right: 0,
    halfStrip: 8.4,
  }));
  if (typeof obstacle === "object") Object.assign(samples[1], obstacle);
  const marks = new Uint8Array(3).fill(ROAD_CLASS);
  if (typeof obstacle === "number") marks[0] |= obstacle;
  const walls = {
    left: [9, 9, 9],
    right: [6, 7, obstacle === "wall" ? 2.12 : 10],
  };
  const before = JSON.stringify(samples, (k, v) =>
    k === "link" ? undefined : v,
  );
  const codes = softCorners(samples, marks, walls);
  assert.equal(
    JSON.stringify(samples, (k, v) => (k === "link" ? undefined : v)),
    before,
  );
  return codes;
}
test("確認できる路面・歩道・壁・構造物・接続部を丸めから外す", () => {
  const slopes = example();
  assert.ok(slopes?.[1] > 0);
  for (const block of [
    AREA,
    WIDTH,
    SIDE,
    LANE_COUNT,
    FOOT,
    "fork",
    "jump",
    "structure",
    "bank",
    "mark",
    "layer",
    "wall",
    { bits: BRIDGE },
    { bits: ONE_WAY },
    { bits: UNPAVED },
    { sideR: 2 },
    { paveL: 2 },
    { left: 0.45 },
    { fillet: 0.1 },
    { span: {} },
    { bankPath: {} },
    { median: {} },
    { pavedGap: {} },
    { narrowed: true },
    { shoulderR: 0.25 },
    { apron: 1.6 },
    { width: 2.4 },
    { width: 4.2 },
    { halfStrip: 1.78 },
    { walkL: 1.94 },
    { walkR: 2.15 },
    { opposite: {} },
  ])
    assert.equal(example(block), undefined, JSON.stringify(block));
});
test("符号付きの左右と案内が端点でつながり、透過率は既存のぼかし内で単調に変わる", () => {
  for (const a of [0x111, 0x88a, 0x888, 0xe65, 0xfff])
    for (const b of [0x111, 0x888, 0x44b, 0xfff]) {
      const terms = new Uint16Array([0, a, b, 0]);
      const first = Math.fround(cornerCode(terms, 1)),
        mid = Math.fround(cornerCode(terms, 2)),
        last = Math.fround(cornerCode(terms, 3));
      assert.equal(-mid / 2048, 4096 * a + b);
      for (const side of [-1, 0, 1]) {
        assert.equal(curveShift(first, 1, side), curveShift(mid, 0, side));
        assert.equal(curveShift(mid, 1, side), curveShift(last, 0, side));
        for (let j = 0; j <= 16; j++) {
          const shift = curveShift(mid, j / 16, side);
          assert.ok(Math.abs(shift) <= (side ? 0.0625 : 0.21875));
          if (!side) continue;
          const center = 0.5 + shift / 0.16;
          let last = -1;
          for (let k = 0; k <= 32; k++) {
            const t = k / 32;
            const a = t * (1 - center);
            const x = a / (a + (1 - t) * center);
            assert.ok(x > last && x <= 1);
            last = x;
          }
          assert.equal(last, 1);
        }
      }
    }
});
