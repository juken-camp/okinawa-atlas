import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { inspectCourse, ribbonFilter } from "../../scripts/roads/geometry.mjs";
import { surfaceAt } from "../../scripts/roads/contact.mjs";
import { BRIDGE } from "../../drive/street-profile.ts";
import { levelAt } from "../../drive/roads/spans.ts";

// Public approach nodes, not the two carriageway ends. A routing request
// from the ends alone never uses the mapped walk on the other side.
const a = { name: "本部側", lon: 127.88131535, lat: 26.64964024 };
const b = { name: "瀬底側", lon: 127.87171304, lat: 26.6479909 };
const span = JSON.parse(
  gunzipSync(readFileSync("public/roads/b2/3502-1733.bin")),
)[3].find((s) => s.way === 416330687);
const [[x, z], [u, v, length]] = span.line;
const size = Math.hypot(u - x, v - z),
  dx = (u - x) / size,
  dz = (v - z) / size;
for (const reverse of [false, true])
  test(
    "瀬底の独立歩道は車道と同じ橋に乗り、上部に案内を保つ " +
      (reverse ? "復" : "往"),
    async () => {
      const c = {
        id: "sesoko-independent",
        mode: "walk",
        area: 0,
        from: reverse ? b : a,
        to: reverse ? a : b,
        metres: 460,
      };
      await inspectCourse(
        c,
        async ({ g, at, length: trip, scene, update }) => {
          const n = g.attributes.position.count / 2 - 1;
          let count = 0,
            high = 0,
            mask = 0,
            inside = 0,
            peak = 0;
          const visible = ribbonFilter(g);
          for (const f of [0.45, 0.85, 0.15, 0.45]) {
            await update(f);
            const eye = at(f),
              m = scene.getObjectByName("road-details");
            const deck = surfaceAt(
              m.geometry,
              eye.x,
              eye.z,
              m.position.x,
              m.position.z,
              173,
              69 * m.scale.x,
            );
            const road = surfaceAt(g, eye.x, eye.z, 0, 0, 173);
            for (let i = 1; i <= n; i++) {
              const t = i / n,
                here = at(t),
                a = here.x * 128 - x,
                b = here.z * 128 - z;
              const k = ((a * dx + b * dz) * length) / size;
              if (Math.abs((t - f) * trip) > 168) continue;
              const y = g.userData.deck(t) * 69;
              peak = Math.max(
                peak,
                (Math.abs(y - g.userData.deck((i - 1) / n) * 69) * n) / trip,
              );
              if (k < 1 || k > length - 1) continue;
              const r = ((a * dz - b * dx) * 69) / 128;
              assert.ok(r > 3.9 && r < 5.5);
              assert.equal(g.attributes.offsetM.getX(i * 2), 0);
              const X = (here.x - eye.x) * 69,
                Z = (here.z - eye.z) * 69;
              const base = deck(X, Z),
                paint = road(X, Z, visible);
              assert.ok(Number.isFinite(base) && Number.isFinite(paint));
              high = Math.max(high, Math.abs(y - levelAt(span, k)));
              if (!(g.userData.tags[i] & BRIDGE)) mask++;
              if (paint < base + 0.001 || paint > base + 0.045) inside++;
              count++;
            }
          }
          assert.ok(
            count > 640 &&
              high < 0.045 &&
              mask === 0 &&
              inside === 0 &&
              peak <= 0.146,
            JSON.stringify({ count, high, mask, inside, peak }),
          );
        },
        { sharedHeight: reverse },
      );
    },
  );

import { readSpans } from "../../drive/roads/spans.ts";
import { footway } from "../../drive/roads/span-footways.ts";
import { roadGeometry } from "../../drive/roads/ribbon.ts";
import { fitGrades } from "../../drive/roads/grades.ts";
import { Vector3 } from "three";

test("古いb2や異なる軸・断面に独立歩道を転写しない", async () => {
  const file = "3502-1733.bin";
  const data = gunzipSync(readFileSync("public/lanes/" + file));
  const p = JSON.parse(gunzipSync(readFileSync("public/roads/b2/" + file)));
  const decode = () => readSpans(data, JSON.parse(data), -2, -3, p);
  const valid = (await decode()).find((s) => s.way === span.way);
  assert.ok(footway(valid));
  p[0] = 1;
  assert.equal(await decode(), undefined);
  for (const change of [
    (s) => s.way++,
    (s) => (s.section[3] -= 0.5),
    (s) => s.line.at(-1)[0]++,
    (s) => (s.bearings = [1, 700]),
  ]) {
    const other = structuredClone(valid);
    change(other);
    assert.equal(footway(other), undefined);
  }
  await inspectCourse(
    {
      id: "sesoko-no-deck",
      mode: "walk",
      area: 0,
      from: a,
      to: b,
      metres: 460,
    },
    ({ g, t }) => {
      assert.ok(!g.userData.bridgeCount);
      assert.equal(g.userData.deck(t), g.userData.initialDeck(t));
    },
    { offline: ["roads/b2/"] },
  );
});

test("車、横断、隣接路を除外し橋上だけの短い徒歩は維持する", () => {
  const [[u, v], [U, V]] = footway(span).line;
  const p = new Vector3((u + U) / 256, 0, (v + V) / 256);
  const d = new Vector3(U - u, 0, V - v).normalize(),
    q = new Vector3(d.z, 0, -d.x);
  for (const [walk, dir, gap, metres, want] of [
    [false, d, 0, 35, false],
    [true, d, 0.25, 35, false],
    [true, q, 0, 5, false],
    [true, d, 0, 6, true],
    [true, d, 0, 82, true],
  ]) {
    const at = (t) =>
      p
        .clone()
        .addScaledVector(q, gap / 69)
        .addScaledVector(dir, ((t - 0.5) * metres) / 69);
    const g = roadGeometry(at, metres, walk, () => 0);
    fitGrades(g, metres, [span]);
    assert.equal(!!g.userData.bridgeCount, want);
    assert.equal(g.userData.deck(0.5) * 69 > 20, want);
    g.dispose();
  }
});

function closest(walls, x, z) {
  let best = Infinity;
  for (let i = 0; i < walls.length; i += 4) {
    const a = walls[i],
      b = walls[i + 1],
      u = walls[i + 2] - a,
      v = walls[i + 3] - b;
    const t = Math.max(
      0,
      Math.min(1, ((x - a) * u + (z - b) * v) / (u * u + v * v || 1)),
    );
    best = Math.min(best, Math.hypot(x - a - u * t, z - b - v * t) * 69);
  }
  return best;
}

test("進入・退出時に外側高欄だけを保護し、案内と車道側は開く", async () => {
  await inspectCourse(
    { id: "sesoko-entry", mode: "walk", area: 0, from: a, to: b, metres: 136 },
    async ({ g, at, scene, length: trip, update }) => {
      for (const m of [136, 901, 136]) {
        await update(m / trip);
        const walls = scene.getObjectByName("road-details").userData.walkWalls;
        for (let k = -8; k <= 8; k += 0.25) {
          const t = (m + k) / trip,
            p = at(t);
          const i = Math.round(t * (g.attributes.position.count / 2 - 1));
          const d = g.attributes.offsetM.getX(2 * i);
          const dir = at(t + 0.5 / trip)
            .sub(at(t - 0.5 / trip))
            .normalize();
          assert.ok(
            closest(walls, p.x + (dir.z * d) / 69, p.z - (dir.x * d) / 69) >
              0.485,
          );
        }
        for (let k = 0.1; k < 8; k += 0.25) {
          const m0 = m === 136 ? k : length - k;
          const px = (x + ((u - x) * m0) / length) / 128,
            pz = (z + ((v - z) * m0) / length) / 128;
          const wall = (r) =>
            closest(walls, px + (dz * r) / 69, pz - (dx * r) / 69);
          assert.ok(wall(5.965) < 0.03);
          for (let r = 2.9; r <= 4.2; r += 0.1) assert.ok(wall(r) > 0.5);
        }
      }
    },
    { offline: ["roads/w1/"] },
  );
});

test("来間の狭い右歩道では逆方向でも同じ高欄を避けて歩く", async () => {
  const from = { name: "宮古", lon: 125.270807, lat: 24.7301968 };
  const to = { name: "来間", lon: 125.2573503, lat: 24.7211549 };
  for (const rev of [false, true]) {
    await inspectCourse(
      {
        id: "kurima-footway",
        area: 2,
        mode: "walk",
        metres: 843,
        from: rev ? to : from,
        to: rev ? from : to,
      },
      ({ g, at, t, scene, length }) => {
        const { offsetM, vergeM, roadWidth, position } = g.attributes;
        const i = Math.round(t * (position.count / 2 - 1)),
          k = i * 2;
        assert.ok(g.userData.tags[i] & BRIDGE);
        assert.ok(
          Math.abs(roadWidth.getX(k) + vergeM.getX(k) + vergeM.getY(k) - 1.5) <
            0.01,
        );
        const offset = offsetM.getX(k);
        assert.ok((rev ? -offset : offset) > 0.25 && Math.abs(offset) <= 0.32);
        const p = at(t),
          dir = at(t + 0.5 / length)
            .sub(at(t - 0.5 / length))
            .normalize();
        const walls = scene.getObjectByName("road-details").userData.walkWalls;
        const gap = closest(
          walls,
          p.x + (dir.z * offset) / 69,
          p.z - (dir.x * offset) / 69,
        );
        assert.ok(gap > 0.49 && gap < 0.7);
      },
    );
  }
});

// Start and end on the continuing walk, not on the first bridge node.
// This exercises both the grade between surveys and the offset filter.
for (const [name, area, x0, z0, x1, z1] of [
  ["来間", 2, 125.27132655, 24.73054691, 125.25675842, 24.72094838],
  ["平安座", 0, 127.9140846, 26.33175125, 127.9181736, 26.33173922],
])
  test(
    name + "の独立歩道は両岸65mを含む往復も段差と高欄への接触を生まない",
    async () => {
      const a = { lon: x0, lat: z0, name },
        b = { lon: x1, lat: z1, name };
      const elevations = [];
      for (const rev of [false, true]) {
        await inspectCourse(
          {
            id: "footway-approach",
            mode: "walk",
            area,
            metres: 65,
            from: rev ? b : a,
            to: rev ? a : b,
          },
          async ({ g, at, scene, length, update }) => {
            const { position, offsetM } = g.attributes,
              n = position.count / 2 - 1;
            let slope = 0,
              free = Infinity;
            const heights = [];
            for (const end of [65, length - 65]) {
              await update(end / length);
              const walls =
                scene.getObjectByName("road-details").userData.walkWalls;
              for (let m = end - 48; m < end + 12; m += 0.25) {
                const t = m / length,
                  p = at(t),
                  dir = at(t + 0.5 / length)
                    .sub(at(t - 0.5 / length))
                    .normalize();
                const k = t * n,
                  i = Math.floor(k),
                  d = k - i;
                const off =
                  offsetM.getX(2 * i) * (1 - d) + offsetM.getX(2 * i + 2) * d;
                free = Math.min(
                  free,
                  closest(
                    walls,
                    p.x + (off * dir.z) / 69,
                    p.z - (off * dir.x) / 69,
                  ),
                );
              }
            }
            for (let i = 0; i <= n; i++) {
              const y = position.getY(i * 2) * 69;
              if (i)
                slope = Math.max(
                  slope,
                  (Math.abs(y - heights[i - 1]) * n) / length,
                );
              heights.push(y);
            }
            const desc = JSON.stringify({ name, rev, free, slope });
            assert.ok(
              slope < 0.146 && free > 0.485 && g.userData.bridgeCount > 30,
              desc,
            );
            elevations.push(rev ? heights.reverse() : heights);
          },
        );
      }
      const delta = Math.max(
        ...elevations[0].map((y, i) => Math.abs(y - elevations[1][i])),
      );
      assert.ok(delta < 0.03, "順逆差 " + delta);
    },
  );
