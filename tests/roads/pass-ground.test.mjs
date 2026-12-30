import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import { passFor, readBores } from "../../drive/roads/bores.ts";
import { passGround } from "../../drive/roads/passes.ts";
import packed from "../../drive/roads/passes.json" with { type: "json" };
import { BRIDGE } from "../../drive/street-profile.ts";
import {
  baseContact,
  localSurfaces,
} from "../../scripts/roads/branch-contact.mjs";
import {
  approachRoutes,
  checkPassRoute,
} from "../../scripts/roads/approach-routes.mjs";
import { inspectCourse, terrain } from "../../scripts/roads/geometry.mjs";

test("山間部の5枚も現在のlanesの版、行、位置、向きに一致したときだけ使う", async () => {
  const entries = Object.entries(packed.profiles);
  assert.equal(entries.length, 5);
  for (const [id, packet] of entries) {
    const read = (dir) =>
      gunzipSync(readFileSync("public/" + dir + "/" + id + ".bin"));
    assert.deepEqual(packet, JSON.parse(read("roads/t1")));
    const data = Uint8Array.from(read("lanes")).buffer;
    const rows = JSON.parse(new TextDecoder().decode(data));
    const [x, z] = id.split("-").map(Number);
    const parse = (p, bytes = data, a = x, b = z) =>
      readBores(bytes, rows, a - 3504, b - 1736, p);
    assert.deepEqual(await parse(packet), packet[3]);
    const previous = data.slice(0);
    new Uint8Array(previous)[0] ^= 1;
    assert.equal(await parse(packet, previous), undefined);
    assert.equal(await parse(packet, data, x + 1), undefined);
    assert.equal(await parse(packet, data, x, z - 1), undefined);
    const invalid = [
      (p) => p[0]++,
      (p) => (p[1] = "0".repeat(64)),
      (p) => p[2]++,
      (p) => (p[3][0].rows[0][0] = rows.length),
      (p) => p[3][0].line[p[3][0].rows[0][1]][0]++,
      (p) => p[3][0].line.reverse(),
    ];
    for (const corrupt of invalid) {
      const copy = structuredClone(packet);
      corrupt(copy);
      assert.equal(await parse(copy), undefined, id);
    }
  }
});

test("異なる島の高さ、標高区画なし、未検証の坑道には補正を使わない", () => {
  const base = terrain(0);
  const pages = new Map(
    packed.groups.flatMap(([ends]) =>
      ends.map(([a, b]) => [
        7008 + Math.floor(a / 8192) + "-" + (3472 + Math.floor(b / 8192)),
        true,
      ]),
    ),
  );
  const wrong = (x, z) => base(x, z) + 1;
  assert.equal(passGround(base, base, new Map()), undefined);
  assert.equal(passGround(wrong, wrong, pages), undefined);
  const active = passGround(base, base, pages);
  assert.ok(active);
  assert.equal(passFor(base), undefined);
  let count = 0;
  for (const packet of active.profiles.values())
    for (const b of packet[3]) {
      if (!active.matches(b)) continue;
      count++;
      for (const update of [
        (q) => q.line[0][0]++,
        (q) => q.line.at(-1)[1]++,
        (q) => q.terrain[0][0]++,
      ]) {
        const other = structuredClone(b);
        update(other);
        assert.equal(active.matches(other), false);
      }
    }
  assert.ok(count > 0);
  const [id, packet] = active.profiles.entries().next().value;
  try {
    packed.profiles[id] = [0, ...packet.slice(1)];
    assert.equal(passGround(base, base, pages), undefined);
  } finally {
    packed.profiles[id] = packet;
  }
  const property = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  try {
    Object.defineProperty(globalThis, "crypto", {
      configurable: true,
      value: undefined,
    });
    assert.equal(passGround(base, base, pages), undefined);
  } finally {
    Object.defineProperty(globalThis, "crypto", property);
  }
});

for (const c of approachRoutes())
  test(
    c.region + " 共通標高と同時に用意した坑道をt1配信なしでも使う",
    async () => {
      await inspectCourse(
        { ...c, metres: 0 },
        async ({ g, at, length, update, height, requests }) => {
          const local = passFor(height);
          assert.ok(local?.profiles.size);
          for (const m of [445, length / 2, length - 100])
            await update(m / length);
          assert.ok(g.userData.boreFit?.some((q) => q === 2));
          for (const id of local.profiles.keys())
            assert.ok(!requests.includes("roads/t1/" + id + ".bin"));
          // GSI 5A/B regression controls, not a second pavement survey.
          const [m, reference] = {
            "approach-omoto": [445, 49.01],
            "approach-central": [445, 73.51],
            "approach-takuji": [475, 79.7],
          }[c.id];
          const t = m / length,
            { x, z } = at(t),
            surface = g.userData.deck(t) * 69;
          assert.ok(Math.abs(surface - reference) < 3);
          assert.ok(Math.abs(surface - height(x, z) * 69) < 3);
        },
        { sharedHeight: true, portalPairs: true, offline: ["roads/t1/"] },
      );
    },
  );

test("別の両坑口を往復しても入口の高さを保ち、地上の路肩と枝道を支える", async () => {
  const c = checkPassRoute();
  await inspectCourse(
    { ...c, metres: 0 },
    async (ctx) => {
      const { g, at, length, update, height } = ctx;
      const locks = passFor(height);
      assert.ok(locks?.profiles.size);
      const readings = [];
      for (const m of [493, 920, 493]) {
        await update(m / length);
        const t = m / length,
          p = at(t),
          deck = g.userData.deck(t) * 69;
        assert.ok(Math.abs(deck - height(p.x, p.z) * 69) < 2);
        readings.push(deck);
        const { position, roadWidth, vergeM } = g.attributes;
        const n = position.count / 2 - 1;
        const local = localSurfaces(ctx, m, 81);
        let checked = 0;
        for (
          let k = Math.ceil(((m - 58) * n) / length);
          (k * length) / n <= m + 58;
          k++
        ) {
          if (g.userData.under[k] || g.userData.tags[k] & BRIDGE) continue;
          const a = 2 * k,
            b = a + 1;
          const x =
            (0.5 * (position.getX(a) + position.getX(b)) - local.p.x) * 69;
          const z =
            (0.5 * (position.getZ(a) + position.getZ(b)) - local.p.z) * 69;
          const dx = position.getX(b) - position.getX(a);
          const dz = position.getZ(b) - position.getZ(a);
          const d = Math.hypot(dx, dz);
          for (const f of [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1]) {
            const lip = f < 0 ? vergeM.getX(a) : vergeM.getY(a);
            const q = f * (Math.min(8.4, roadWidth.getX(a) / 2 + lip) - 0.16);
            const u = x + (dx * q) / d,
              v = z + (dz * q) / d;
            const h = local.route(u, v, local.visible);
            if (h == null) continue;
            const soil = local.ground(u, v);
            const gap = local.base(u, v, h, soil);
            assert.ok(
              soil - h <= 0.02 && gap <= 0.65,
              JSON.stringify({ m, k, q, h, soil, gap }),
            );
            checked++;
          }
        }
        assert.ok(checked > 520);
        const turns = baseContact(ctx, m, 52);
        for (const turn of turns)
          assert.ok(turn.gap <= 0.27, JSON.stringify(turn));
      }
      assert.equal(readings[0], readings[2]);
    },
    { sharedHeight: true, portalPairs: true, trackArms: true },
  );
});
