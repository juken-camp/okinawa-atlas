import { test } from "node:test";
import assert from "node:assert/strict";
import { network } from "../../drive/roads/network.ts";
import { shortTurn, easeTurns } from "../../drive/roads/short-turn.ts";
import { FIXED, FREE, STRUCTURE } from "../../drive/roads/branch-grades.ts";
import { BRIDGE, UNPAVED } from "../../drive/street-profile.ts";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { approachRoutes } from "../../scripts/roads/approach-routes.mjs";
import {
  localSurfaces,
  baseContact,
} from "../../scripts/roads/branch-contact.mjs";

function plan({
  reverse = false,
  lift = 5,
  roll = 0.12,
  bits = 0,
  layer = 0,
  width = 3,
  length = 12.5,
  mark = true,
  sea,
  other,
  path,
  back = false,
  over = false,
} = {}) {
  const n = length / 69;
  const edge = reverse ? [width, n, 0, 0, 0, bits] : [width, 0, 0, n, 0, bits];
  const rows = [
    edge,
    [6, 0, -20 / 69, 0, 0, 0],
    [6, 0, 0, 0, 20 / 69, 0],
    [3, n, 0, 30 / 69, 10 / 69, 0, { layer }],
    [3, n, 0, (back ? 8 : 20) / 69, -15 / 69, 0],
  ];
  if (other) rows.push(other);
  const graph = network(rows);
  const active = new Set(rows.slice(1, 3).map((r) => graph.links.get(r)));
  const project = (x, z, e, support) => {
    const gap = x * 69 - 4.4;
    if (mark && gap > 0.54) support.add(e);
    return {
      gap,
      y: (60 + lift) / 69 + roll * z,
      pin: over && x * 69 > 6 ? STRUCTURE : gap > 0.54 ? FREE : FIXED,
    };
  };
  return shortTurn(
    graph.links.get(edge),
    active,
    project,
    () => 60 / 69,
    graph,
    path ? network([path]) : undefined,
    sea,
  );
}

test("狭い短絡路だけを方向に依存せず両交差点と中間に分ける", () => {
  const a = plan(),
    b = plan({ reverse: true });
  assert.equal(a.start, true);
  assert.equal(b.start, false);
  assert.equal(a.marks.length, 5);
  const xs = a.marks.map((t) => t * (12.5 + 0.76) - 0.38);
  assert.ok(xs[1] > 4.4 && xs[1] < 4.59 && xs[3] > 10 && xs[3] < 11);
  assert.ok(Math.abs(xs[2] - (xs[1] + xs[3]) * 0.5) < 1e-6);
  for (let i = 0; i < 5; i++)
    assert.ok(Math.abs(a.marks[i] + b.marks[4 - i] - 1) < 1e-8);
});
test("切土上は路肩の一対だけを加えて遠い側の三差路の中点を維持", () => {
  const cut = { roll: 0.06, lift: -1.5, mark: false };
  for (const reverse of [false, true]) {
    const a = plan({ ...cut, reverse });
    assert.equal(a.cut, true);
    const xs = a.marks
      .map((f) => (reverse ? 1 - f : f) * 13.26 - 0.38)
      .sort((x, y) => x - y);
    assert.equal(xs.length, 4);
    assert.ok(xs[1] > 4.4 && xs[1] < 4.59);
    assert.ok(Math.abs(xs[2] - 6.25) < 1e-8);
  }
  for (const opt of [
    { roll: 0.03 },
    { lift: -5 },
    { lift: 0.1 },
    { mark: true },
    { over: true },
    { sea: () => 0 },
    { path: [3, 7 / 69, -12 / 69, 7 / 69, 12 / 69, 0] },
  ])
    assert.equal(plan({ ...cut, ...opt }), undefined, JSON.stringify(opt));
});

test("未支持・別層・橋・未舗装・海・他の動線が横切る場合は従来形状を維持する", () => {
  const other = [3, 7 / 69, -12 / 69, 7 / 69, 12 / 69, 0];
  for (const opts of [
    { mark: false },
    { layer: 1 },
    { bits: BRIDGE },
    { bits: UNPAVED },
    { length: 20 },
    { width: 6 },
    { roll: 0.05 },
    { lift: 3.9 },
    { lift: 8 },
    { sea: () => -3 },
    { other },
    { path: other },
    { back: true },
    { over: true },
  ])
    assert.equal(plan(opts), undefined, JSON.stringify(opts));
});
test("中間の二隅だけを下げ、持ち上げ・保護点・地面への食い込みを許さない", () => {
  const p = [
    0, 70, 1, 0, 70.3, -1, 3, 69.3, 1, 3, 69.35, -1, 6, 68, 1, 6, 68.2, -1,
  ].map((x) => x / 69);
  for (const [pin, raw, change] of [
    [FREE, 63, true],
    [FIXED, 63, false],
    [STRUCTURE, 63, false],
    [FREE, 68.8, false],
  ]) {
    const q = p.slice();
    easeTurns(q, [1, 1, pin, 0, 0, 0], [0, 2, 4], () => raw / 69);
    assert.equal(q[7] < p[7], change);
    assert.equal(q[10] < p[10], change);
    q.forEach((x, i) =>
      assert.ok(i === 7 || i === 10 ? x <= p[i] : x === p[i]),
    );
  }
  const r = p.slice();
  r[7] -= 0.005;
  easeTurns(r, [1, 1, 0, 0, 0, 0], [0, 2, 4], () => 63 / 69);
  assert.equal(r[10], p[10]);
});
test("実際の取付けで極端な三角形がなく、下流側の支持を失わない", async () => {
  const c = approachRoutes().find((q) => q.id === "approach-takuji");
  await inspectCourse(
    c,
    async (ctx) => {
      const m = 1375;
      await ctx.update(m / ctx.length);
      const { batch, p } = localSurfaces(ctx, m, 68);
      const arm = batch.userData.arms.find(
        ({ e }) =>
          e.width === 3 &&
          Math.abs(e.metres - 12.58) < 0.02 &&
          Math.hypot(e.b.x - p.x, e.b.z - p.z) * 69 < 4,
      );
      assert.ok(arm);
      const r = batch.attributes.position;
      for (let k = arm.first; k < arm.last; k += 3) {
        const [i, j, l] = [0, 1, 2].map((v) => batch.index.getX(k + v));
        const x = r.getX(j) - r.getX(i),
          z = r.getZ(j) - r.getZ(i),
          h = r.getY(j) - r.getY(i);
        const u = r.getX(l) - r.getX(i),
          v = r.getZ(l) - r.getZ(i),
          w = r.getY(l) - r.getY(i);
        const det = Math.abs(x * v - z * u);
        const lengths = [
          x * x + z * z,
          u * u + v * v,
          (u - x) ** 2 + (v - z) ** 2,
        ];
        assert.ok(Math.max(...lengths) / det < 3);
        assert.ok(Math.hypot(h * v - z * w, x * w - h * u) / det < 0.72);
      }
      const contact = baseContact(ctx, m, 47);
      assert.ok(contact.length > 10);
      for (const point of contact)
        assert.ok(point.gap < 0.27, JSON.stringify(point));
    },
    { trackArms: true },
  );
});

test("緩い切土の取付けは路肩まで主路面の下に収まり、奥側は支持が続く", async () => {
  const c = approachRoutes().find((q) => q.id === "approach-takuji");
  await inspectCourse(
    c,
    async (ctx) => {
      const m = 1375;
      await ctx.update(m / ctx.length);
      const { batch, p, ground, base, branches, route, visible } =
        localSurfaces(ctx, m, 76);
      const { e } = batch.userData.arms.find(
        ({ e }) =>
          e.width === 3 &&
          Math.abs(e.metres - 12.58) < 0.02 &&
          Math.hypot(e.b.x - p.x, e.b.z - p.z) * 69 < 4,
      );
      let under = 0,
        exposed = 0;
      for (let s = 0; s < e.metres; s += 0.25)
        for (const d of [-1.4, 0, 1.4]) {
          const x = (e.b.x - p.x) * 69 - e.dx * s + e.dz * d;
          const z = (e.b.z - p.z) * 69 - e.dz * s - e.dx * d;
          const y = branches(x, z),
            main = route(x, z, visible);
          assert.ok(Number.isFinite(y));
          if (main != null) {
            under++;
            assert.ok(y <= main - 0.01 && y > main - 0.05);
          } else {
            exposed++;
            const gap = base(x, z, y, ground(x, z));
            assert.ok(gap >= -0.02 && gap < 0.27);
          }
        }
      assert.ok(under > 45 && exposed > 80);
    },
    { trackArms: true, sharedHeight: true, portalPairs: true, hillside: true },
  );
});
