import { test } from "node:test";
import assert from "node:assert/strict";
import { BRIDGE, NO_WALK, UNPAVED } from "../../drive/street-profile.ts";
import { AREA } from "../../drive/roads/width.ts";
import { fillets, guideBend, returnCode } from "../../drive/roads/fillets.ts";
import { courses } from "../../scripts/roads/courses.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { interpolation } from "../../scripts/roads/interpolation.mjs";

function junction(reversed = false) {
  const v = { links: [{}, {}, {}] };
  const a = { kind: 5, dx: 1, dz: 0, b: v };
  const b = reversed
    ? { kind: 6, dx: 0, dz: 1, b: v }
    : { kind: 6, dx: 0, dz: -1, a: v };
  return [18, 29, 40, 48, 59, 70].map((angle, index) => ({
    index,
    link: index < 3 ? a : b,
    forward: index < 3 || !reversed,
    offset: 1.4,
    width: 5.6,
    bits: 0,
    sideL: index < 3 ? 2 : 0,
    paveL: index < 3 ? 4 : 1,
    vergeL: 2.45,
    left: 0,
    right: index === 2 || index === 3 ? 1 : 0,
    nx: -Math.sin((angle * Math.PI) / 180),
    nz: -Math.cos((angle * Math.PI) / 180),
  }));
}

test("鋭い左折の内側だけを補い、橋・既知の外形・脇道への開口・歩道の明示的な欠如を除く", () => {
  for (const reversed of [true, false]) {
    const s = junction(reversed);
    fillets(s, 1.5, new Uint8Array(s.length));
    assert.ok(s[2].fillet > 0.8 && s[3].fillet > 0.8);
    for (const row of s) {
      assert.equal(row.width, 5.6);
      assert.equal(row.offset, 1.4);
      assert.equal(row.vergeL, 2.45);
      assert.ok(row.vergeL - (row.fillet ?? 0) >= 1.15);
    }
  }
  for (const patch of [
    { bits: BRIDGE },
    { bits: UNPAVED },
    { bits: NO_WALK },
    { sideL: 1 },
    { left: 0.1 },
    { median: {} },
    { pavedGap: {} },
    { paveL: 0 },
    { span: {} },
  ]) {
    const s = junction();
    Object.assign(s[2], patch);
    fillets(s, 1.5, new Uint8Array(s.length));
    assert.ok(s.every((r) => !r.fillet));
  }
  for (const i of [0, 1, 4, 5]) {
    const s = junction();
    s[i].span = {};
    fillets(s, 1.5, new Uint8Array(s.length));
    assert.ok(s.every((r) => !r.fillet));
  }
  const rows = junction();
  fillets(rows, 1.5, new Uint8Array(rows.length).fill(AREA));
  assert.ok(rows.every((r) => !r.fillet));
  const right = junction();
  right[3].link.dz = 1;
  fillets(right, 1.5, new Uint8Array(right.length));
  assert.ok(right.every((r) => !r.fillet));
});

test("排水端の幅と勾配が入口・出口の両方で復号でき、案内の横移動を制限する", () => {
  const step = 1.4996;
  for (const a of [0, 0.05, 0.34, 1.25])
    for (const b of [0, 0.05, 0.34, 1.25]) {
      const prev = { fillet: a, shoulderL: 0.25 },
        q = { fillet: b };
      const v = Math.fround(returnCode(q, prev, step));
      if (!a && !b) {
        assert.equal(v, 0);
        continue;
      }
      assert.ok(v > 0 && v < 2 ** 23);
      assert.equal((v % 2048) / 1000, b);
      const slope = (Math.floor(v / 2048) - 2048) / 1024;
      assert.ok(Math.abs(slope * step - (Math.max(a, 0.25) - b)) < 0.001);
      assert.ok(guideBend(b) <= 0.782);
    }
});

test("石垣の左折で進行距離と歩道を維持し、排水端と案内の角を分散する", async () => {
  const course = courses.find((c) => c.id === "ishigaki");
  await inspectCourse({ ...course, metres: 159.2 }, ({ g, at, length }) => {
    const {
      uv,
      vergeM: v,
      roadWidth: w,
      offsetM: o,
      crossAxis: n,
      paving: p,
    } = g.attributes;
    const count = uv.count / 2 - 1;
    const lo = Math.floor((154 * count) / length),
      hi = Math.ceil((176 * count) / length);
    const guide = [],
      channel = [];
    let changed = 0;
    for (let i = lo; i <= hi; i++) {
      const k = 2 * i,
        origin = at(i / count);
      const edge = (v.getZ(k) % 2048) / 1000,
        half = w.getX(k) * 0.5;
      const total = Math.max(edge, Math.floor(p.getY(k) / 8) * 0.25);
      const track = o.getX(k) + guideBend(edge);
      const push = (points, d) =>
        points.push([
          origin.x * 69 + n.getX(k) * d,
          origin.z * 69 + n.getY(k) * d,
        ]);
      push(guide, track);
      push(channel, half + total - 0.151);
      if (!edge) continue;
      changed++;
      assert.ok(o.getX(k) > 1.2 && o.getX(k) < 1.55);
      assert.ok(track < half - 0.45);
      assert.ok(v.getY(k) - total >= 1.15);
      assert.equal(v.getZ(k), v.getZ(k + 1));
    }
    assert.ok(changed > 4);
    function peak(points) {
      let prev,
        d = 0;
      for (let i = 1; i < points.length; i++) {
        const x = points[i][0] - points[i - 1][0],
          z = points[i][1] - points[i - 1][1];
        const a = Math.atan2(z, x);
        if (i > 1)
          d = Math.max(d, (Math.acos(Math.cos(a - prev)) * 180) / Math.PI);
        prev = a;
      }
      return d;
    }
    assert.ok(peak(channel) < 65);
    assert.ok(peak(guide) < 55);
    for (const row of interpolation(g, true, lo, hi)) assert.ok(row[3] < 0.02);
  });
});
