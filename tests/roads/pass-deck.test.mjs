import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { approachGuide, fitPassDeck } from "../../drive/roads/pass-deck.ts";
import { maxGradeStep } from "../../drive/roads/corner-grades.ts";
import packed from "../../drive/roads/passes.json" with { type: "json" };
import limits from "../../drive/roads/tiles.json" with { type: "json" };
import { approachRoutes } from "../../scripts/roads/approach-routes.mjs";
import { plan, pathAt } from "../../scripts/roads/courses.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { baseContact } from "../../scripts/roads/branch-contact.mjs";
import { readBores } from "../../drive/roads/bores.ts";

function example(reverse = false) {
  const data = {
    line: [0, 0, 256, 0],
    length: 138,
    pivot: 72,
    level: 80.4,
    slopes: [-0.01, 0.008],
  };
  const p = [],
    y = Array(267).fill(80.8);
  for (let j = 0; j < y.length; j++) {
    const k = reverse ? y.length - 1 - j : j;
    const x = (k - 64) / 69;
    p.push(x, 0, -8 / 69, x, 0, 8 / 69);
  }
  return {
    p,
    y,
    data,
    marks: new Map([
      [0, 80.8],
      [266, 80.8],
    ]),
    ground: () => 80 / 69,
  };
}
const fit = ({ p, y, data, marks, ground }) =>
  fitPassDeck(p, y, 1, marks, ground, data);

test("橋上では図面の変化点と両勾配、接続部では既存の拘束と面勾配を守る", () => {
  const a = example(),
    b = example(true);
  assert.equal(fit(a), true);
  assert.equal(fit(b), true);
  assert.deepEqual(a.y, b.y.reverse());
  assert.equal(a.y[136], 80.4);
  assert.ok(Math.abs(a.y[90] - a.y[80] + 0.1) < 1e-6);
  assert.ok(Math.abs(a.y[170] - a.y[160] - 0.08) < 1e-6);
  for (let i = 1; i < a.y.length; i++) {
    if (i < 24 || i >= 242) assert.equal(a.y[i], 80.8);
    assert.ok(
      Math.abs(a.y[i] - a.y[i - 1]) <= 69 * maxGradeStep(a.p, 1, i) + 1e-6,
    );
  }
});

test("地表不一致・余白不足・別方向・途切れ・坑口重畳・過大補正は全区間を見送る", () => {
  for (const change of [
    (a) => (a.ground = () => 1),
    (a) => a.marks.set(235, 80.8),
    (a) => (a.data.length = 175),
    (a) => (a.data.slopes[0] = 0.052),
    (a) => (a.p[6 * 90 + 2] += 0.05),
    (a) => a.p.splice(0, 30 * 6),
    (a) => (a.y[100] = 60),
    (a) => (a.y[243] += 4),
    (a) => (a.data.line = [0, 0, 0, 256]),
  ]) {
    const a = example();
    change(a);
    const before = a.y.slice();
    assert.equal(fit(a), undefined);
    assert.deepEqual(a.y, before);
  }
});

test("検証済みの同じ lanes 行に結び、他の実測橋と重なる場合は登録しない", async () => {
  const id = "3504-1733";
  const bytes = gunzipSync(readFileSync("public/lanes/" + id + ".bin"));
  const rows = JSON.parse(bytes);
  assert.deepEqual(rows[4225], [6, 10700, 14155, 10375, 13941, 1]);
  const packet = packed.profiles[id];
  const bores = await readBores(
    Uint8Array.from(bytes).buffer,
    rows,
    0,
    -3,
    packet,
  );
  const candidate = bores.find(
    (b) => b.line[0][0] === 9487 && b.line[0][1] === -36313,
  );
  assert.ok(candidate);
  const fixed = new Set([candidate]);
  const bind = (p = packet, seen = fixed) =>
    approachGuide(new Map([[id, p]]), seen, () => 80 / 69);
  assert.equal(bind()?.size, 1);
  assert.equal(bind().has(candidate), true);
  assert.equal(bind().has(structuredClone(candidate)), false);
  assert.equal(bind([1, "different", ...packet.slice(2)]), undefined);
  assert.equal(bind(packet, new Set(bores)), undefined);
  const guards = limits.spanLimits[id];
  guards.push([81, -276, 84, -273]);
  try {
    assert.equal(bind(), undefined);
  } finally {
    guards.pop();
  }
});

test("共有標高の実橋で支点の高さ、同じ接線と支持を両方向で保つ", async () => {
  const site = approachRoutes().find((q) => q.id === "approach-takuji");
  for (const reverse of [false, true]) {
    const c = reverse
      ? { ...site, mode: "walk", from: site.to, to: site.from }
      : site;
    await inspectCourse(
      c,
      async (ctx) => {
        const { g, length, update } = ctx,
          p = g.attributes.position,
          n = p.count / 2 - 1;
        const index = (k) => (reverse ? n - k : k);
        const y = (i) => p.getY(index(i) * 2) * 69;
        const seen = Array.from({ length: n + 1 }, (_, i) => y(i));
        const m = reverse ? length - 2.6 : 2.6;
        await update(m / length);
        const support = baseContact(ctx, m, 128);
        assert.ok(
          support.length > 30 && support.every((row) => row.gap <= 0.27),
        );
        let max = 0,
          min = Infinity;
        for (let i = 1; (i * length) / n < 207; i++) {
          max = Math.max(max, (Math.abs(y(i) - y(i - 1)) * n) / length);
          min = Math.min(min, y(i));
        }
        assert.ok(max < 0.0095 && Math.abs(min - 80.418) < 0.003);
        assert.deepEqual(
          Array.from({ length: n + 1 }, (_, i) => y(i)),
          seen,
        );
      },
      { trackArms: true, sharedHeight: true, portalPairs: true },
    );
  }
});

test("坑口に着く前に曲がる旅程も同じ検証済み縦断を使う", async () => {
  const source = approachRoutes().find((q) => q.id === "approach-takuji");
  const { route } = plan(source),
    { at } = pathAt(route);
  const { x, z } = at(465 / route.length);
  const to = {
    name: "西側取付け",
    lon: ((x + 448512) / 524288) * 360 - 180,
    lat:
      (Math.atan(Math.sinh(Math.PI * (1 - (z + 222208) / 262144))) * 180) /
      Math.PI,
  };
  await inspectCourse(
    { ...source, to, metres: 100 },
    async ({ g, length, update }) => {
      const u = g.userData;
      assert.equal(u.boreFit, undefined);
      const center = u.deck(81 / length) * 69;
      assert.ok(Math.abs(center - 80.418) < 0.003);
      for (const t of [0.9, 0.05, 0.55]) {
        await update(t);
        assert.equal(u.deck(81 / length) * 69, center);
      }
      assert.equal(u.deck(0.81), u.initialDeck(0.81));
    },
    { sharedHeight: true, portalPairs: true },
  );
});
