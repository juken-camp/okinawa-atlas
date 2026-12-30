import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { readSpans, levelAt } from "../../drive/roads/spans.ts";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { bridgeRoutes } from "../../scripts/roads/bridge-routes.mjs";
import { surfaceAt } from "../../scripts/roads/contact.mjs";
import { channelRoutes } from "../../scripts/roads/channel-routes.mjs";

import { bearingContacts } from "../../scripts/roads/landings.mjs";
import { armLevels } from "../../scripts/roads/arm-levels.mjs";
import { coord } from "../../scripts/roads/courses.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";

const way = 123891237;
const raw = gunzipSync(readFileSync("public/lanes/3496-1739.bin"));
const source = JSON.parse(
  gunzipSync(readFileSync("public/roads/b2/3496-1739.bin")),
);
const decode = (packet) => readSpans(raw, JSON.parse(raw), -8, 3, packet);
test("端部の短い取付区間を延長に算入せず、改変された橋台位置は拒否する", async () => {
  const spans = await decode(source),
    s = spans?.find((q) => q.way === way);
  assert.ok(s);
  assert.equal(s.rows.length, 8);
  assert.deepEqual(s.bearings, [6, 246]);
  assert.deepEqual(s.supports, [30, 30, 50, 80, 50]);
  assert.deepEqual(s.section, [4, 0.5, 0.5, 2, 0]);
  assert.equal(s.line.at(-1)[2], 262);
  for (const invalid of [
    undefined,
    null,
    [],
    [0, 262],
    [6, 245],
    [8, 248],
    [6, 246, 262],
    [-1, 239],
    [246, 6],
  ]) {
    const packet = structuredClone(source);
    packet[3].find((q) => q.way === way).bearings = invalid;
    assert.equal(await decode(packet), undefined, JSON.stringify(invalid));
  }
});

const trips = bridgeRoutes().filter((c) => c.way === way);
for (const c of [
  ...trips,
  channelRoutes().find((c) => c.id === "channel-geruma-walk"),
]) {
  test(c.id + " 同じ四橋脚を保ち、航路に低い桁を渡さない", async () => {
    const span = source[3].find((q) => q.way === way);
    await inspectCourse(
      c,
      async (ctx) => {
        const { g, scene, update, length } = ctx;
        assert.equal(g.userData.piers, 4);
        assert.equal(g.userData.channelSpans, 0);
        const details = scene.getObjectByName("road-details");
        const { geometry, position } = details,
          v = geometry.attributes.position;
        // Looking upward from water level, find the first actual underside.
        const y = v.clone();
        for (let i = 0; i < y.count; i++) y.setY(i, -v.getY(i));
        const low = surfaceAt(
          {
            attributes: { position: y },
            index: geometry.index,
            drawRange: geometry.drawRange,
          },
          position.x,
          position.z,
          position.x,
          position.z,
          400,
          1,
        );
        function beneath(m, r = 0) {
          const j = span.line.findIndex((p) => p[2] >= m);
          const [x, z, start] = span.line[j - 1],
            [u, t, end] = span.line[j];
          const f = (m - start) / (end - start);
          const d = Math.hypot(u - x, t - z);
          const a = ((x + (u - x) * f) / 128 - position.x) * 69,
            b = ((z + (t - z) * f) / 128 - position.z) * 69;
          return -low(a + (r * (t - z)) / d, b - (r * (u - x)) / d);
        }
        // Only the estimated navigation strip, not the full water width.
        for (let m = 127; m <= 185; m += 0.5) {
          const clear = beneath(m);
          assert.ok(
            clear >= 10.1 && clear < levelAt(span, m) - 1,
            "at " + m + ": " + clear,
          );
        }
        // Dry approaches are closed below ground, never another span.
        for (const [lo, hi] of [
          [0, 6],
          [246, 262],
        ])
          for (let m = lo + 0.25; m < hi; m += 0.5)
            for (const r of [-2, -1, 0, 1, 2, 3.5])
              assert.ok(beneath(m, r) < 0, "unsupported " + m + "/" + r);
        if (c.way !== way) {
          const tips = [span.line[0], span.line.at(-1)];
          const ends = armLevels(ctx, ctx.t * ctx.length, 180).filter((p) =>
            tips.some(([x, z]) => x === 128 * p.x && z === 128 * p.z),
          );
          assert.equal(ends.length, 2);
          for (const q of ends) {
            assert.equal(q.group, "structure");
            assert.ok(q.gap !== null && q.gap < 0.02, JSON.stringify(q));
          }
          return;
        }
        const a = g.attributes,
          n = a.position.count / 2 - 1,
          mid = Math.round(n / 2) * 2;
        assert.equal(a.roadWidth.getX(mid), 4);
        assert.equal(a.vergeM.getX(mid), c.reverse ? 2.5 : 0.5);
        assert.equal(a.vergeM.getY(mid), c.reverse ? 0.5 : 2.5);
        if (c.mode === "walk")
          assert.ok(
            Math.abs(a.offsetM.getX(mid) - (c.reverse ? -3.5 : 3.5)) < 0.04,
          );
        const init = Array.from({ length: n + 1 }, (_, i) =>
          a.position.getY(2 * i),
        );
        for (let i = 1; i <= n; i++)
          assert.ok(
            (Math.abs(init[i] - init[i - 1]) * 69 * n) / length <= 0.146,
          );
        for (const t of [0, 1, 0.5]) {
          await update(t);
          for (let i = 0; i <= n; i++)
            assert.ok(Math.abs(g.userData.deck(i / n) - init[i]) * 69 < 0.01);
        }
      },
      { trackArms: true },
    );
  });
}

// Exercise the same joints without crossing the bridge (including trips
// too short for an a1 page), and while driving through both approaches.
const endpoint = (x, z) => ({
  name: "取付道",
  ...coord({ x: x / 128, z: z / 128 }),
});
const north = endpoint(-126000, 52597),
  south = endpoint(-125871, 53583);
const { from: a, to: b } = trips.find((c) => !c.reverse);
for (const c of trips)
  for (const [leg, u, v] of [
    ["north", north, a],
    ["south", b, south],
    ["pass", north, south],
  ]) {
    const id = c.id.replace("bridge", leg);
    const trip = {
      ...c,
      id,
      from: c.reverse ? v : u,
      to: c.reverse ? u : v,
      metres: leg === "pass" ? 310 : 0,
    };
    test(id + " 実幅に連続して接続し、高欄と足元を離す", async () => {
      await inspectCourse(trip, async (ctx) => {
        const { g, update, length } = ctx;
        const { position, roadWidth, offsetM } = g.attributes;
        const n = position.count / 2 - 1;
        const expected = c.mode === "walk" ? (c.reverse ? -3.5 : 3.5) : 0.98;
        const check = (j) => {
          assert.equal(roadWidth.getX(j * 2), 4);
          assert.ok(Math.abs(offsetM.getX(j * 2) - expected) < 0.04);
        };
        if (leg !== "pass") {
          const end = Number((leg === "north") !== c.reverse);
          await update(end);
          const q = bearingContacts(ctx, end);
          assert.equal(q.n, 55);
          assert.equal(q.gaps, 0, JSON.stringify(q));
          assert.ok(q.step < 0.08);
          check(n * end);
        } else {
          let tagged = 0;
          for (let i = 1; i <= n; i++) {
            const delta = Math.abs(
              roadWidth.getX(2 * i) - roadWidth.getX(2 * i - 2),
            );
            assert.ok((delta * n) / length < 0.28);
            if (g.userData.tags[i] & BRIDGE) {
              tagged++;
              check(i);
            }
          }
          assert.ok(tagged > 160);
        }
      });
    });
  }

import { entries } from "../../drive/roads/bank-sides.ts";
import { network } from "../../drive/roads/network.ts";

test("橋詰から上る側道の縦断を折り返さず、最初の分岐と別層へ渡さない", () => {
  const span = {
    ...source[3].find((q) => q.way === way),
    grade: [
      [0, 12, -2],
      [262, 6.76, -2],
    ],
  };
  const deck = [
    7,
    0,
    0,
    0,
    10 / 69,
    BRIDGE,
    undefined,
    { span, start: 0, end: 10 },
  ];
  const a = [7, 0, 0, 0, -15 / 69, 0],
    b = [7, 0, -60 / 69, 0, -15 / 69, 0];
  const side = [3, 0, -60 / 69, 10 / 69, -60 / 69, 0],
    ahead = [7, 0, -60 / 69, 0, -90 / 69, 0];
  const graph = network([deck, a, b, side, ahead]);
  const rise = entries(graph);
  const sample = (d, e) => 69 * rise(0, -d / 69, graph.links.get(e), 0);
  assert.ok(Math.abs(sample(0, a) - 11.895) < 1e-5);
  assert.ok(Math.abs(sample(15, a) - sample(15, b)) < 1e-5);
  assert.equal(sample(60, b), 0);
  assert.equal(sample(60, side), 0);
  assert.equal(sample(60, ahead), 0);
  for (const other of [
    [7, 0, 0, 15 / 69, 0, 0],
    [...a, { layer: 1 }],
    [7, 0, 0, 0, -15 / 69, BRIDGE],
  ])
    assert.equal(entries(network([deck, other])), undefined);
});
