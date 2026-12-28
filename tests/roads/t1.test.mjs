import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { readBores, portalLevels } from "../../drive/roads/bores.ts";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { courses } from "../../scripts/roads/courses.mjs";

function read(id) {
  const bytes = gunzipSync(readFileSync("public/lanes/" + id + ".bin"));
  const data = Uint8Array.from(bytes).buffer,
    rows = JSON.parse(bytes);
  const [x, z] = id.split("-").map(Number);
  const raw = JSON.parse(
    gunzipSync(readFileSync("public/roads/t1/" + id + ".bin")),
  );
  return { raw, decode: (p) => readBores(data, rows, x - 3504, z - 1736, p) };
}

test("t1 の基点行・両端・距離・区画境界にまたがる項目が一致", async () => {
  let edges = 0,
    parts = 0;
  const structures = new Map();
  const tiles = readdirSync("public/roads/t1").filter((id) =>
    id.endsWith(".bin"),
  );
  for (const file of tiles) {
    const { raw, decode } = read(file.slice(0, -4));
    const bores = await decode(raw);
    assert.ok(bores?.length, file);
    for (const b of bores) {
      const p = b.line[0].join(",");
      const entry = structures.get(p) ?? {
        line: b.line,
        h: b.terrain,
        pairs: [],
      };
      assert.deepEqual(b.line, entry.line);
      assert.deepEqual(b.terrain, entry.h);
      entry.pairs.push(...b.rows.map((v) => v[1]));
      structures.set(p, entry);
      parts++;
      edges += b.rows.length;
    }
  }
  assert.equal(tiles.length, 22);
  assert.equal(structures.size, 68);
  assert.equal(edges, 386);
  assert.equal(parts, 72);
  for (const { pairs, line } of structures.values())
    assert.deepEqual(
      pairs.sort((a, b) => a - b),
      Array.from({ length: line.length - 1 }, (_, i) => i),
    );
});

test("壊れた縦断、古い地図への対応、異常な標高を適用しない", async () => {
  const { raw, decode } = read("3504-1733");
  assert.equal(await decode(), undefined);
  for (const adjust of [
    (p) => p[0]++,
    (p) => (p[1] = "0".repeat(64)),
    (p) => p[2]++,
    (p) => (p[3][0].line[0][0] += 300),
    (p) => (p[3][0].line[0][2] = 5),
    (p) => (p[3][0].terrain[0] = [800, 1, 1, 2]),
    (p) => (p[3][0].terrain[1] = [20, 0, 1, 2]),
    (p) => (p[3][0].terrain[1] = [20, 1, 1, NaN]),
    (p) => (p[3][0].rows[0][0] = -3),
    (p) => p[3][0].rows.push(p[3][0].rows[0]),
    (p) => (p[3][0].line = null),
    (p) => p[3].push(null),
  ]) {
    const q = structuredClone(raw);
    adjust(q);
    assert.equal(await decode(q), undefined, "unsafe " + adjust.toString());
  }
});

test("片側欠測、崖、粗い地形、出典の異なる高低差を混ぜない", () => {
  const b = {
    line: [
      [0, 0, 0],
      [180, 0, 100],
    ],
    rows: [[0, 0]],
  };
  const height = (x) => (12 + x * 2) / 69;
  for (const left of [
    null,
    [9, 1, 6, 0],
    [9, 2, 0, 0],
    [9, 4, 0, 0],
    [-1, 1, 0, 0],
  ]) {
    const q = portalLevels({ ...b, terrain: [left, [9, 1, 1, 0]] }, height);
    assert.equal(q.reliable, false);
    assert.equal(q.road(0), 12 + 0.138);
  }
});

test("区画にトンネルがあっても離れた道路に縦断を取得しない", async () => {
  const c = courses.find((c) => c.id === "chatan");
  await inspectCourse(c, ({ g, requests }) => {
    assert.ok(requests.some((r) => r.startsWith("lanes/")));
    assert.ok(!requests.some((r) => r.startsWith("roads/t1/")));
    assert.equal(g.userData.boreFit, undefined);
  });
});
