import test from "node:test";
import assert from "node:assert/strict";
import { courses } from "../../scripts/roads/courses.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";

for (const [id, metres, minimum, carriage, left, right] of [
  ["kouri", 850, 17, 6, 3.5, 0.75],
  ["kurima", 1270, 19, 5, 0.75, 2],
]) {
  test(
    id + " navigation channel has a summit, with the correct one-sided walk",
    async () => {
      const c = { ...courses.find((c) => c.id === id), metres };
      await inspectCourse(c, async ({ g, t, length, update }) => {
        const { position, vergeM, roadWidth } = g.attributes;
        const n = position.count / 2 - 1;
        const k = 2 * Math.round(n * t);
        assert.ok(g.userData.tags[k / 2] & BRIDGE);
        const h = g.userData.deck(t) * 69;
        assert.ok(h > minimum, "deck " + h + " m");
        assert.equal(roadWidth.getX(k), carriage);
        assert.equal(vergeM.getX(k), right);
        assert.equal(vergeM.getY(k), left);
        const orig = position.getY(k);
        for (const m of [0, length - 10, metres]) {
          await update(m / length);
          assert.equal(position.getY(k), orig);
          assert.equal(g.userData.deck(t) * 69, h);
        }
        for (let i = 0; i <= n; i++) {
          const y = position.getY(i * 2);
          assert.ok(Math.abs(g.userData.deck(i / n) - y) * 69 < 1e-4);
          assert.equal(position.getY(i * 2 + 1), y);
          if (i)
            assert.ok(
              Math.abs(y - position.getY(i * 2 - 2)) * 69 <=
                (length / n) * 0.146,
              "step at " + (i * length) / n,
            );
        }
      });
    },
  );
}

import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { readSpans, levelAt, locate } from "../../drive/roads/spans.ts";
import { bridgeRoutes, crossings } from "../../scripts/roads/bridge-routes.mjs";
import { audit } from "../../scripts/roads/geometry.mjs";

function packet(f) {
  const get = (kind) => gunzipSync(readFileSync("public/" + kind + "/" + f));
  const [u, v] = f.slice(0, -4).split("-").map(Number);
  const data = get("lanes");
  const message = JSON.parse(get("roads/b2"));
  const decode = async (p = message) =>
    readSpans(data, JSON.parse(data), u - 3504, v - 1736, p);
  return { decode, message };
}
test("each page agrees with the immutable lane order, direction and geometry", async () => {
  const ways = new Set(),
    added = new Set();
  let edges = 0,
    addedEdges = 0;
  for (const f of readdirSync("public/roads/b2")) {
    const { decode } = packet(f);
    const spans = await decode();
    assert.ok(spans?.length);
    for (const s of spans) {
      if (s.way === 123891237) {
        added.add(s.way);
        addedEdges += s.rows.length;
      } else {
        ways.add(s.way);
        edges += s.rows.length;
      }
      for (const [m, y] of s.grade)
        assert.ok(Math.abs(levelAt(s, m) - y) < 1e-6);
      for (const [a, z, m] of s.line) assert.ok(Number.isFinite(levelAt(s, m)));
    }
  }
  // The original 11 bridges and 58 rows remain, plus two paired
  // structures (four directional ways and five lane rows).
  for (const [, , way] of crossings)
    assert.ok((way === 123891237 ? added : ways).has(way));
  for (const way of [743286959, 743286960, 660728463, 660728468])
    assert.ok(ways.has(way));
  assert.equal(ways.size, 15);
  assert.equal(edges, 63);
  assert.equal(added.size, 1);
  assert.equal(addedEdges, 8);
});
test("二つの車道の対応を片方だけや異なる向きの記録から作らない", async () => {
  const { decode, message } = packet("3503-1737.bin");
  const pair = (p) => p[3].find((r) => r.way === 743286959);
  const mate = (p) => p[3].find((r) => r.way === 743286960);
  assert.equal((await decode()).filter((s) => s.pair).length, 4);
  for (const mutate of [
    (p) => delete pair(p).pair,
    (p) => (pair(p).pair.mate = pair(p).way),
    (p) => (pair(p).pair.mate = 660728468),
    (p) => delete mate(p).pair.tower,
    (p) => (mate(p).pair.tower.anchor[3] = null),
    (p) => (mate(p).grade[1][1] += 0.25),
    (p) => mate(p).line.reverse(),
    (p) => {
      pair(p).pair.tower.pitch = 21;
      mate(p).pair.tower.pitch = 21;
    },
  ]) {
    const stale = structuredClone(message);
    mutate(stale);
    assert.equal(await decode(stale), undefined);
  }
});
test("盛土は橋の陸側で連続した元の2車道にだけ対応する", async () => {
  const { decode, message } = packet("3503-1737.bin");
  const east = (p) => p[3].find((r) => r.way === 743286960);
  const west = (p) => p[3].find((r) => r.way === 743286959);
  const decoded = await decode();
  const fills = decoded.flatMap((s) => s.banks ?? []);
  assert.equal(fills.length, 6);
  assert.equal(fills.flatMap((b) => b.rows).length, 136);
  const paths = fills.flatMap((b) => b.paths ?? []);
  const entries = fills.flatMap((b) => b.entries ?? []);
  assert.equal(entries.length, 2);
  assert.deepEqual(
    entries.map((e) => e.map((p) => p[2])),
    [
      [839.095, 847.013, 852.271],
      [964.752, 971.863, 978.909],
    ],
  );
  for (const e of entries) {
    assert.equal(paths.filter((p) => p.at(-1)[2] === e[0][2]).length, 1);
    assert.equal(paths.filter((p) => p[0][2] === e.at(-1)[2]).length, 1);
  }
  // One additional approach segment from 962.430 to 964.752 m.
  const continued = paths.find((p) => p.at(-1)[2] === entries[1][0][2]);
  assert.equal(continued.at(-2)[2], 962.43);
  assert.equal(continued.length - 1, 7);
  const through = paths.filter(
    (line) => !entries.some((e) => line.at(-1)[2] === e[0][2]),
  );
  assert.equal(through.length, 4);
  assert.equal(
    through.reduce((n, line) => n + line.length - 1, 0),
    56,
  );
  assert.equal(paths.length, 6);
  assert.equal(
    paths.reduce((n, line) => n + line.length - 1, 0),
    70,
  );
  const walks = (p) => east(p).banks.find((b) => b.paths).paths;
  const linked = (p) =>
    p[3].flatMap((r) => r.banks ?? []).find((b) => b.entries);
  for (const mutate of [
    (p) => delete west(p).banks,
    (p) => linked(p).entries.reverse(),
    (p) => linked(p).entries[0].reverse(),
    (p) => linked(p).entries.push(linked(p).entries[0]),
    (p) => (linked(p).entries[0][1][0] += 15),
    (p) => (linked(p).entries[0][1][2] = 0),
    (p) => linked(p).entries[0][2][1]++,
    (p) => linked(p).entries[0].pop(),
    (p) => delete linked(p).paths,
    (p) => walks(p).push(null),
    (p) => walks(p)[0].reverse(),
    (p) => (walks(p)[0][0][0] += 0.01),
    (p) => (walks(p)[0][1][2] += 0.05),
    (p) => (walks(p)[0][1][2] = null),
    (p) => (walks(p)[0][1][0] += 48),
    (p) => walks(p).push(walks(p)[0]),
    (p) => east(p).banks[0].line[1][0]++,
    (p) => east(p).banks[1].rows.reverse(),
    (p) => east(p).banks[0].rows[0]++,
    (p) => (east(p).banks[1].grade[0][1] += 0.1),
    (p) => (east(p).banks[1].grade[1][2] = null),
    (p) => (east(p).banks[1].grade[1][0] = 0),
    (p) => (east(p).banks[1].to = west(p).way),
    (p) => (east(p).banks[0].end = 1),
  ]) {
    const stale = structuredClone(message);
    mutate(stale);
    assert.equal(await decode(stale), undefined);
  }
});
test("do not attach surplus geometry or grades from a stale or malformed file", async () => {
  const { decode, message } = packet("3473-1757.bin");
  for (const change of [
    (p) => (p[0] = 1),
    (p) => (p[1] = "0".repeat(64)),
    (p) => p[2]--,
    (p) => p[3][0].rows[0][0]++,
    (p) => p[3][0].line[1][0]++,
    (p) => (p[3][0].grade[1][1] = NaN),
    (p) => (p[3][0].grade[2][1] = 56),
    (p) => (p[3][0].supports[0] = 0),
    (p) => (p[3][0].arch = null),
    (p) =>
      (p[3][0].arch = {
        kind: "langer",
        start: 28,
        end: 125,
        rise: 16,
        bays: 50000,
      }),
    (p) =>
      (p[3][0].arch = { kind: "deck", start: 6, end: 175, drops: [8, null] }),
    (p) =>
      (p[3][0].arch = {
        kind: "balanced",
        start: 115,
        end: 25,
        drop: 8,
        wing: 35,
      }),
    (p) => (p[3][0].section[2] = 9),
    (p) => p[3][0].grade.reverse(),
    (p) => (p[3][0].grade[1] = null),
    (p) => p[3].push(p[3][0]),
  ]) {
    const p = structuredClone(message);
    change(p);
    assert.equal(await decode(p), undefined);
  }
});
test("a crossing, lateral path and zero direction do not acquire the road profile", async () => {
  const [s] = await packet("3473-1757.bin").decode();
  const [a, b] = s.line[0],
    [u, v] = s.line[1];
  const x = (a + u) / 256,
    z = (b + v) / 256,
    dx = u - a,
    dz = v - b,
    len = Math.hypot(dx, dz);
  assert.equal(locate(s, x, z, dx, dz).along, true);
  assert.equal(locate(s, x, z, -dx, -dz).along, false);
  assert.equal(locate(s, x, z, -dz, dx), undefined);
  assert.equal(locate(s, x, z, 0, 0), undefined);
  assert.equal(
    locate(s, x + (dz / len) * 0.04, z - (dx / len) * 0.04, dx, dz),
    undefined,
  );
});
test("no profile request on unrelated tiles, safe heights without b2", async () => {
  await inspectCourse(
    courses.find((c) => c.id === "kume"),
    ({ requests }) => {
      assert.ok(!requests.some((name) => name.includes("roads/b2/")));
    },
  );
  const c = { ...courses.find((c) => c.id === "kouri"), metres: 850 };
  await inspectCourse(
    c,
    ({ g, t }) => {
      assert.ok(g.userData.deck(t) < 1 / 69);
      assert.ok(!g.userData.bridgeCount);
      assert.equal(g.userData.deck(t), g.userData.initialDeck(t));
    },
    { offline: ["roads/b2/"] },
  );
});

test("a walking route keeps the guardrail beyond the walk in both directions", async () => {
  for (const c of bridgeRoutes().filter(
    (c) => c.mode === "walk" && c.way === 64181932,
  )) {
    await inspectCourse(c, ({ g, at, t, scene }) => {
      const k = Math.round(t * (g.attributes.position.count / 2 - 1));
      const side = g.attributes.offsetM.getX(2 * k);
      assert.ok(Math.abs(side - (c.reverse ? 5 : -5)) < 0.015);
      const walls = scene.getObjectByName("road-details").userData.walkWalls;
      const p = at(t),
        d = at(t + 0.001)
          .sub(p)
          .normalize();
      p.x += (d.z * side) / 69;
      p.z -= (d.x * side) / 69;
      let nearest = Infinity;
      for (let i = 0; i < walls.length; i += 4) {
        const u = walls[i] - p.x,
          v = walls[i + 1] - p.z;
        const dx = walls[i + 2] - walls[i],
          dz = walls[i + 3] - walls[i + 1];
        const f = Math.max(
          0,
          Math.min(1, -(dx * u + dz * v) / (dx * dx + dz * dz || 1)),
        );
        nearest = Math.min(nearest, 69 * Math.hypot(u + f * dx, v + f * dz));
      }
      assert.ok(nearest > 1.35 && nearest < 1.53, "nearest wall " + nearest);
    });
  }
});
test("the added deck and the approach retain continuous support over land and water", async () => {
  for (const c of courses.filter((c) => ["kouri", "kurima"].includes(c.id))) {
    const result = await inspectCourse(c, audit);
    assert.ok(result.bridgeGap > 10 && result.approachGap > 10);
    assert.equal(result.supported, result.deepCut);
    assert.equal(
      result.unsupported + result.offMesh + result.buried + result.jump,
      0,
    );
  }
});

test("a shoulder-only bridge leaves room on both sides of the walker", async () => {
  const c = bridgeRoutes().find((c) => c.id === "bridge-irabu-walk");
  await inspectCourse(c, ({ g, t }) => {
    const { roadWidth, vergeM, offsetM, position } = g.attributes;
    const k = Math.round(t * (position.count / 2 - 1)) * 2;
    const fromLane = Math.abs(offsetM.getX(k)) - roadWidth.getX(k) / 2;
    assert.ok(
      fromLane > 0.45 && vergeM.getY(k) - fromLane > 0.45,
      "to outer edge: " + (vergeM.getY(k) - fromLane),
    );
  });
});

import { walkingPositions } from "../../drive/roads/placement.ts";
test("a known one-sided walk on a bridge outranks the longer ordinary approach", () => {
  const samples = Array.from({ length: 260 }, (_, i) => ({
    width: 6,
    dx: 1,
    dz: 0,
    vergeR: 2,
    vergeL: 1.3,
    sideL: i < 210 ? 2 : 1,
    sideR: i < 210 ? 1 : 2,
    span: i < 210 ? undefined : { along: true },
  }));
  walkingPositions(samples);
  assert.ok(samples.every((s) => s.offset < 0));
});
