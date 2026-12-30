import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { setImmediate as tick } from "node:timers/promises";
import { groundRows, groundPlan } from "../../drive/roads/ground.ts";
import { tide } from "../../drive/roads/tide.ts";
import files from "../../drive/roads/tiles.json" with { type: "json" };
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { courses } from "../../scripts/roads/courses.mjs";

const unpack = (id) =>
  JSON.parse(gunzipSync(readFileSync("public/roads/h1/" + id + ".bin")));
test("地形の補助区画の個数・座標・保護地点・海岸方向の復号", () => {
  assert.deepEqual(
    readdirSync("public/roads/h1").sort(),
    files.h1.map((id) => id + ".bin"),
  );
  let n = 0,
    fixed = 0,
    shore = 0;
  for (const id of files.h1) {
    const [u, v] = id.split("-").map(Number);
    const page = groundRows(id, unpack(id));
    assert.ok(page, id);
    const cells = new Set();
    for (const p of page.nodes) {
      assert.equal(Math.floor(p.x / 64) + 7008, u);
      assert.equal(Math.floor(p.z / 64) + 3472, v);
      cells.add(Math.floor(p.x) * 65536 + Math.floor(p.z));
    }
    assert.equal(cells.size, page.nodes.length);
    n += page.nodes.length;
    fixed += page.fixed.length;
    shore += page.coast.length / 4;
  }
  assert.deepEqual(
    [files.h1.length, n, fixed, shore],
    [257, 155832, 2418, 80523],
  );
});

test("古い版・別の区画・異常な標高・折れた海岸情報から一部分だけ採用しない", () => {
  const id = files.h1[0];
  const valid = [1, id, [1, 10], [2], [0, 0, 1, 1]];
  assert.ok(groundRows(id, valid));
  for (const [i, damaged] of [
    [0, 0],
    [1, files.h1[1]],
    [2, [1, 10, 1, 22]],
    [2, [1, -32768]],
    [2, [1, 12000]],
    [2, [1, 5, 0, 6]],
    [2, [262145, 1]],
    [3, [2, 3]],
    [3, [-1]],
    [4, [0, 0, 0, 0]],
    [4, [0, 0, 36, 0]],
    [4, [0, 0, 1]],
    [4, [2070, 18, 2, 2]],
  ]) {
    const copy = valid.slice();
    copy[i] = damaged;
    assert.equal(groundRows(id, copy), undefined);
  }
});
test("狭い水路の向こうの陸と遠い無資料の地形を下げない", () => {
  const edge = (x, v) => ({ x, z: v > 0 ? 0 : 1, u: 0, v, len: 1 });
  const cells = new Map([[0, [edge(0.15, -1), edge(0.85, 1)]]]);
  const sea = tide(cells, new Set([0]));
  assert.equal(sea.amount(0.5, 0.5), 1);
  for (const x of [0.01, 0.15, 0.85, 0.9, 5, 8])
    assert.equal(sea.amount(x, 0.5), 0);
});
test("補助地形を必要区画だけ取り込み、戻りや逆シークでやり直さない", async () => {
  const c = courses.find((c) => c.id === "shuri");
  await inspectCourse(c, async ({ g, requests, update }) => {
    const ids = () => requests.filter((s) => s.startsWith("roads/h1/"));
    assert.ok(ids().length > 0 && ids().length < 10);
    const before = ids();
    assert.equal(g.userData.reliefStatus, "ready");
    const original = g.userData.terrainShift;
    assert.ok(original?.some((x) => Math.abs(x) > 0.1));
    for (const t of [0.5, 0, 1, 0.23, 0.75]) await update(t);
    assert.strictEqual(g.userData.terrainShift, original);
    assert.deepEqual(ids(), before);
  });
  await inspectCourse(
    c,
    ({ g }) => {
      assert.equal(g.userData.reliefStatus, "fallback");
      assert.equal(g.userData.terrainShift, undefined);
      assert.ok(Number.isFinite(g.userData.deck(0.5)));
    },
    { offline: ["roads/h1/"] },
  );
});
test("準備に間に合わなかった標高で走行中の道路を動かさない", async (t) => {
  const id = files.h1[Math.floor(files.h1.length * 0.5)];
  const [u, v] = id.split("-").map(Number);
  const g = {
    userData: { relief: [0, 0] },
    attributes: {
      position: {
        count: 2,
        getX: () => 64 * (u - 7008) + 31,
        getZ: () => 64 * (v - 3472) + 31,
      },
    },
  };
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const delayed = Promise.withResolvers();
  let calls = 0,
    abort = 0;
  t.mock.method(globalThis, "fetch", async (url, { signal }) => {
    assert.equal(url, "./roads/h1/" + id + ".bin");
    signal.addEventListener("abort", () => abort++);
    return delayed.promise;
  });
  const plan = groundPlan(() => calls++);
  plan.update(g, 500);
  assert.equal(g.userData.reliefStatus, "loading");
  t.mock.timers.tick(2800);
  assert.equal(g.userData.reliefStatus, "fallback");
  assert.equal(abort, 1);
  delayed.resolve(new Response(readFileSync("public/roads/h1/" + id + ".bin")));
  await tick();
  plan.update(g, 500);
  assert.equal(g.userData.reliefStatus, "fallback");
  assert.equal(calls, 1);
  plan.dispose();
});

test("全区画の応答後に展開だけが描画タスクで待たされる場合も一度だけ適用", async (t) => {
  const id = files.h1[0];
  const [u, v] = id.split("-").map(Number);
  const g = {
    attributes: {
      position: {
        count: 2,
        getX: () => 64 * (u - 7008) + 22,
        getZ: () => 64 * (v - 3472) + 22,
      },
    },
  };
  const { corridor } = await import("../../drive/roads/corridor.ts");
  let controller,
    calls = 0;
  const started = Promise.withResolvers(),
    ready = Promise.withResolvers();
  const response = new Response(
    new ReadableStream({
      start(c) {
        controller = c;
      },
    }),
  );
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(globalThis, "fetch", async () => {
    started.resolve();
    return response;
  });
  const plan = corridor(
    "h1",
    5,
    () => calls++,
    () => true,
    groundRows,
    () => {},
    (_a, _b, rows) => ready.resolve(rows),
  );
  plan.update(g, 500);
  await started.promise;
  await tick();
  t.mock.timers.tick(2900);
  controller.enqueue(readFileSync("public/roads/h1/" + id + ".bin"));
  controller.close();
  const pages = await ready.promise;
  assert.ok(pages?.has(id));
  assert.equal(calls, 1);
  plan.dispose();
});

test("岩礁の補助標高は同じ区画の対応する海岸片だけに付ける", () => {
  let pages = 0,
    edges = 0;
  for (const id of files.h1) {
    const data = unpack(id);
    const row = groundRows(id, data);
    if (!row.reefs) continue;
    pages++;
    edges += row.reefs.size;
    for (const [i, h] of row.reefs) {
      assert.ok(i >= 0 && i * 4 < row.coast.length);
      assert.ok(h >= 0.4 && h <= 80.4);
    }
    for (const bad of [
      null,
      [],
      [0],
      [0, 0],
      [0, 805],
      [0.5, 7],
      [0, 5, 0, 5],
      [row.coast.length / 4, 20],
    ])
      assert.equal(groundRows(id, [...data.slice(0, 5), bad]), undefined);
  }
  assert.deepEqual([pages, edges], [86, 3111]);
});

test("橋と坑道の全線分に対応する保護セルを h1 に含める", () => {
  const fixed = new Set();
  for (const id of files.h1) {
    const page = groundRows(id, unpack(id));
    for (const p of page.fixed)
      if (p.y === 3) fixed.add(Math.floor(p.x) * 65536 + Math.floor(p.z));
  }
  const missing = new Set();
  // Check the intervals used to compile the controls. Some lines span
  // more than one h1 tile and their endpoints alone are insufficient.
  for (const family of ["b2", "t1"])
    for (const id of files[family]) {
      const page = JSON.parse(
        gunzipSync(readFileSync("public/roads/" + family + "/" + id + ".bin")),
      );
      for (const { line } of page[3]) {
        for (let i = 1; i < line.length; i++) {
          const [x, z] = line[i - 1],
            [u, v] = line[i];
          const n = Math.max(
            1,
            Math.ceil((Math.hypot(u - x, v - z) * 3) / 128),
          );
          for (let j = 0; j <= n; j++) {
            const a = Math.floor((x + ((u - x) * j) / n) / 128);
            const b = Math.floor((z + ((v - z) * j) / n) / 128);
            if (!fixed.has(a * 65536 + b))
              missing.add([family, id, a, b].join("/"));
          }
        }
      }
    }
  assert.deepEqual([...missing], []);
});
