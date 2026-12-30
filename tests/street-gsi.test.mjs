import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import grid from "../detail-gsi-grid.json" with { type: "json" };
import index from "../detail-gsi.json" with { type: "json" };
import kinds from "../detail-kinds.json" with { type: "json" };
import catalog from "../scripts/settlements-audit.json" with { type: "json" };
import { readSettlement } from "../drive/settlements.ts";
import {
  decodeStreets,
  nearbyStreets,
  streetRecords,
} from "../street-source.ts";
import { streetBuildings } from "../street-symbols.ts";
import { decodeDistrict, districtBytes, matches } from "../street-gsi-data.ts";
import { appendGsi, streetGsi, touchedCells } from "../street-gsi.ts";

const read = (group, key) =>
  readFileSync("public/" + group + "/" + key + ".bin");
const raw = (b) => Uint8Array.from(gunzipSync(b)).buffer;
const bytes = (b) => Uint8Array.from(b).buffer;
const words = (k) => k.split("-").map(Number);
function bounds(key) {
  const [x, y] = words(key);
  const left = (x - 14016) * 32,
    top = (y - 6944) * 32;
  return { left, top, right: left + 32, bottom: top + 32, density: 96 };
}

// Encode the expected official outlines on the ordinary ODV1 integer grid.
// The production decoder must recover exactly the same local shape and height.
function expectedTile(key, district, indices) {
  const [x, y] = words(key),
    [u, v] = words(district);
  const output = [];
  function unsigned(n) {
    while (n >= 128) {
      output.push(128 + (n % 128));
      n = Math.floor(n / 128);
    }
    output.push(n);
  }
  const signed = (n) => unsigned(n < 0 ? -1 - 2 * n : 2 * n);
  for (const [id, row] of indices) {
    output.push(kinds.indexOf("gsi"));
    unsigned(id);
    signed(0);
    unsigned((row.length - 1) / 2);
    let px = (x - 4 * u) * 16384,
      py = (y - 4 * v) * 16384;
    for (let j = 1; j < row.length; j += 2) {
      const qx = row[j] * 4,
        qy = row[j + 1] * 4;
      signed(qx - px);
      signed(qy - py);
      px = qx;
      py = qy;
    }
  }
  const header = Buffer.alloc(12);
  header.write("ODV1");
  header.writeUInt16LE(x, 4);
  header.writeUInt16LE(y, 6);
  header.writeUInt32LE(indices.length, 8);
  return decodeStreets(
    key,
    bytes(Buffer.concat([header, Buffer.from(output)])),
  );
}

test("全86地区の全頂点・区画・件数が通常地図と一致し、3102だけ表示高を別途推定する", async () => {
  let candidates = 0,
    added = 0,
    firm = 0;
  const masks = {},
    seen = new Set(),
    bands = [0, 0, 0];
  for (const [district, [n, size, digest]] of Object.entries(catalog.files)) {
    const file = read("settlements", district);
    assert.equal(file.length, size);
    assert.equal(createHash("sha256").update(file).digest("hex"), digest);
    const codes = [];
    const originals = readSettlement(
      raw(file),
      district,
      n,
      (_shape, _edge, code) => codes.push(code),
    );
    candidates += originals.length;
    const entry = index.districts[district];
    if (!entry) continue;
    assert.equal(entry[0], n);
    assert.equal(districtBytes(district), size);
    const groups = await decodeDistrict(district, bytes(file));
    const selected = new Set();
    const mask = Buffer.from(entry[4], "base64");
    const [u, v] = words(district);
    for (const [key, decode] of groups) {
      const rows = decode();
      const box = bounds(key);
      const prior = decodeStreets(key, raw(read("streets", key)));
      assert.equal(matches(key, prior), true, key);
      assert.ok(prior.every((r) => r.id < 2 ** 47));
      const expected = [];
      for (const r of rows) {
        const i = r.id - 2 ** 47 - (u * 4096 + v) * 100000;
        assert.ok(i >= 0 && i < n && Number.isSafeInteger(i));
        assert.ok(!seen.has(r.id));
        seen.add(r.id);
        selected.add(i);
        assert.ok(
          r.x0 >= box.left &&
            r.y0 >= box.top &&
            r.x1 < box.right &&
            r.y1 < box.bottom,
        );
        assert.equal(r.kind, "gsi");
        assert.equal(r.measure, 0);
        assert.ok([3101, 3102].includes(codes[i]));
        if (codes[i] === 3102) {
          firm++;
          const band = Math.round(originals[i][0] / 3.3) - 1;
          bands[band]++;
          assert.equal(r.gsiEstimate, [10.6, 11.2, 13.1][band]);
        } else assert.equal(Object.hasOwn(r, "gsiEstimate"), false);
        masks[key] |= touchedCells(
          r.x0 - box.left,
          r.y0 - box.top,
          r.x1 - box.left,
          r.y1 - box.top,
        );
        expected.push([r.id, originals[i]]);
      }
      const reference = expectedTile(key, district, expected);
      assert.deepEqual(
        rows.map(({ gsiEstimate, ...raw }) => raw),
        reference,
        key,
      );
      const actual = streetBuildings(box, streetRecords(box, [rows]));
      assert.equal(actual.gsi, rows.length);
      assert.equal(actual.measured + actual.levels, 0);
      const ordinary = streetBuildings(box, streetRecords(box, [reference]));
      for (const [j, row] of rows.entries()) {
        if (row.gsiEstimate === undefined) continue;
        assert.ok([3.25, 6.5, 9].includes(ordinary.rows[j][0]));
        ordinary.rows[j][0] = row.gsiEstimate;
      }
      assert.deepEqual(actual, ordinary);
      added += rows.length;
    }
    assert.equal(selected.size, entry[2]);
    for (let i = 0; i < n; i++)
      assert.equal(selected.has(i), Boolean(mask[i >> 3] & (1 << (i % 8))));
  }
  assert.deepEqual(bands, [202, 2192, 964]);
  assert.deepEqual(masks, grid);
  assert.equal(Object.keys(index.guards).length, Object.keys(grid).length);
  assert.deepEqual(
    [candidates, added, firm, Object.keys(masks).length],
    [115062, 102752, 3358, 470],
  );
});

test("古い街区、欠損や同じ長さの破損ファイルから補助建物を作らない", async () => {
  const key = "14018-6934",
    district = "3504-1733";
  const file = read("settlements", district);
  await assert.rejects(decodeDistrict(district, bytes(file.subarray(1))));
  const stop = new AbortController();
  stop.abort();
  await assert.rejects(decodeDistrict(district, bytes(file), stop.signal));
  const copy = bytes(file);
  new Uint8Array(copy)[23] ^= 1;
  await assert.rejects(decodeDistrict(district, copy));
  await assert.rejects(decodeDistrict("3502-1736", bytes(file)));
  await assert.rejects(decodeDistrict("0-0", bytes(file)));
  const records = decodeStreets(key, raw(read("streets", key)));
  assert.ok(matches(key, records));
  const changed = records.slice();
  changed[0] = { ...records[0], measure: records[0].measure + 1 };
  assert.equal(matches(key, changed), false);
  assert.equal(matches(key, records.slice().reverse()), false);
  assert.equal(matches(key, records.slice(1)), false);
});

test("通常地図に既存の学校外形・高さを残し、画面内のみ追加、重複と描画過多を防ぐ", () => {
  const row = {
    id: 2 ** 47,
    kind: "gsi",
    measure: 0,
    level: 0,
    x0: 1,
    y0: 1,
    x1: 2,
    y1: 2,
    points: new Float32Array([1, 1, 2, 1, 2, 2, 1, 2]),
  };
  const school = { ...row, id: 2 ** 46 };
  const campus = { ...row, id: 9, kind: "campus", measure: 18.5 };
  const box = { left: 0, right: 4, top: 0, bottom: 4, density: 120 };
  const base = streetRecords(box, [[school, campus]]);
  const offscreen = { ...row, id: row.id + 1, x0: 6, x1: 7 };
  const unneeded = () => assert.fail("No projection for an uncropped view");
  assert.equal(
    appendGsi(box, base, { parts: [[row, offscreen], [row]] }, unneeded),
    1,
  );
  assert.deepEqual(base.get("gsi"), [school, row]);
  assert.deepEqual(base.get("campus"), [campus]);
  const many = Array.from({ length: 851 }, (_, i) => ({
    ...row,
    id: row.id + i + 1,
  }));
  // The artificial 4 x 4 view has x and z in [0, 4]. The entire
  // school inventory and measured campus must survive both limits.
  const camera = () => ({
    matrix: [0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0.5, 0, 0, -1, -1, 0, 1],
    ground: 0,
  });
  const limited = new Map(base);
  assert.equal(appendGsi(box, limited, { parts: [many] }, camera), 850);
  assert.deepEqual(limited.get("gsi"), [school, row, ...many.slice(0, 850)]);
  assert.equal(streetBuildings(box, limited).measured, 1);
  const intricate = many
    .slice(0, 80)
    .map((r) => ({ ...r, points: new Float32Array(150) }));
  const dense = new Map(base);
  assert.equal(appendGsi(box, dense, { parts: [intricate] }, camera), 74);
  assert.deepEqual(dense.get("gsi"), [school, row, ...intricate.slice(0, 74)]);
  assert.deepEqual(dense.get("campus"), [campus]);
  assert.deepEqual(base.get("gsi"), [school, row]);
  assert.equal(streetBuildings(box, base).measured, 1);
  const sample = [
    { ...row, gsiEstimate: 13.1 },
    { ...row, id: 3, gsiEstimate: 13.1, measure: 17.25 },
    { ...row, id: 4, gsiEstimate: 13.1, measure: -2 },
    school,
  ];
  const result = streetBuildings(box, streetRecords(box, [sample]));
  assert.deepEqual(result.rows.map((shape) => shape[0]), [13.1, 17.25, 6.5, 9]);
  assert.equal(result.measured, 1);
  assert.equal(result.levels, 1);
});

test("予算を超えると画角内と中央を優先し、区画の取得順・視点の高さに依存しない", () => {
  const box = { left: 0, right: 10, top: 0, bottom: 10, density: 100 };
  // The visible part is offset inside the raster, as in an oblique view.
  // A high ID near the focus must beat a lower ID in the padded margin.
  function row(id, x, z) {
    return {
      id: 2 ** 47 + id,
      kind: "gsi",
      measure: 0,
      level: 0,
      x0: x,
      y0: z,
      x1: x + 0.03,
      y1: z + 0.03,
      points: new Float32Array([x, z, x + 0.03, z, x, z + 0.03]),
    };
  }
  const near = Array.from({ length: 800 }, (_, i) =>
    row(i + 900, 2.5 + (i % 40) / 40, 2.5 + Math.floor(i / 40) / 20),
  );
  const edge = Array.from({ length: 50 }, (_, i) =>
    row(i + 850, 4.9, 2.5 + i / 50),
  );
  const far = Array.from({ length: 850 }, (_, i) =>
    row(i, 5.1 + (i % 50) / 50, 4.5 + Math.floor(i / 50) / 17),
  );
  const read = (parts, ground, center) => {
    const data = new Map();
    assert.equal(
      appendGsi(box, data, { parts }, () => ({
        matrix: [
          0.5, 0, 0, 0, 0, 0.25, 0, 0, 0, 0.5, 0, 0,
          -center * 0.5, -center * 0.5 - ground * 0.25, 0, 1,
        ],
        ground,
      })),
      850,
    );
    return data.get("gsi");
  };
  const first = read([far, near, edge], 0, 3);
  assert.deepEqual(new Set(first), new Set([...near, ...edge]));
  assert.deepEqual(read([edge, near, far], 0, 3), first);
  assert.deepEqual(new Set(read([edge, far, near], 1.25, 3)), new Set(first));
  assert.deepEqual(new Set(read([far, edge, near], 0, 3.01)), new Set(first));
  const moved = new Set(read([far, near, edge], 0, 5.5));
  assert.ok(far.filter((r) => moved.has(r)).length > 750);
  assert.equal(near.length + edge.length + far.length, 1700);
});

const turn = () => new Promise((resolve) => setImmediate(resolve));
const near = (key, x = 1, y = 1, w = 5, h = 5) => {
  const cell = bounds(key);
  const left = cell.left + x,
    top = cell.top + y;
  return { left, top, right: left + w, bottom: top + h, density: 128 };
};
function harness(t, load, matches = () => true) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calls = [],
    signals = [];
  let redraws = 0,
    imports = 0;
  const lookup = streetGsi(
    () => {
      redraws++;
    },
    async () => {
      imports++;
      return {
        matches,
        districtBytes,
        loadDistrict: async (k, signal) => {
          signals.push(signal);
          calls.push(k);
          return load(k, signal);
        },
      };
    },
  );
  return {
    lookup,
    calls,
    signals,
    redraws: () => redraws,
    imports: () => imports,
    tick: async (ms = 140) => {
      t.mock.timers.tick(ms);
      await turn();
    },
  };
}
test("遠景・通常街区準備前・未収録小区画・移動時には追加通信せず、停止後に該当地区だけを再利用", async (t) => {
  const key = "14018-6934",
    box = near(key),
    part = [[]];
  const fake = [{ id: 1 }];
  const h = harness(t, () => new Map([[key, () => fake]]));
  h.lookup(near(key, 1, 1, 26, 5), part);
  h.lookup(box);
  h.lookup(near(key, 19, 27, 2, 2), part);
  await h.tick();
  assert.equal(h.imports(), 0);
  h.lookup(box, part);
  await h.tick(100);
  h.lookup();
  await h.tick();
  assert.equal(h.imports(), 0);
  h.lookup(box, part);
  h.lookup(box, part);
  await h.tick();
  assert.deepEqual(h.calls, ["3504-1733"]);
  assert.equal(h.redraws(), 1);
  assert.equal(h.lookup(box, part).parts[0], fake);
  h.lookup();
  assert.equal(h.lookup(box, part).parts[0], fake);
  await h.tick();
  assert.equal(h.calls.length, 1);
});
test("素早く移動した場合の古い応答と不一致の地図を無視", async (t) => {
  let release;
  const late = new Promise((resolve) => {
    release = resolve;
  });
  const h = harness(
    t,
    (k) => (k === "3504-1733" ? late : new Map([["14009-6947", () => [{}]]])),
    (_key, a) => a.length === 0,
  );
  const a = near("14018-6934"),
    b = near("14009-6947"),
    sets = [[]];
  h.lookup(a, sets);
  await h.tick();
  assert.equal(h.signals[0].aborted, false);
  h.lookup(b, sets);
  assert.equal(h.signals[0].aborted, true);
  await h.tick();
  release(new Map([["14018-6934", () => [{}]]]));
  await turn();
  assert.equal(h.redraws(), 1);
  assert.equal(h.lookup(b, sets).key, "14009-6947");
  assert.equal(h.lookup(b, [[{}]]), undefined);
  await h.tick();
  assert.deepEqual(h.calls, ["3504-1733", "3502-1736"]);
});
test("地区の境界では中央を優先し、圧縮済み通信量と保持数に上限を設ける", async (t) => {
  const h = harness(t, () => new Map());
  const box = near("14003-6956", 29, 1, 7, 4);
  assert.deepEqual(nearbyStreets(box), ["14003-6956", "14004-6956"]);
  assert.ok(districtBytes("3500-1739") + districtBytes("3501-1739") > 280000);
  h.lookup(box, [[], []]);
  await h.tick();
  assert.deepEqual(h.calls, ["3501-1739"]);
  for (const key of ["14018-6934", "14009-6947", "14003-6960", "14004-6960"]) {
    h.lookup(near(key), [[]]);
    await h.tick();
  }
  h.lookup(box, [[], []]);
  await h.tick();
  assert.deepEqual(h.calls, [
    "3501-1739",
    "3504-1733",
    "3502-1736",
    "3500-1740",
    "3501-1740",
    "3501-1739",
  ]);
});
test("取得できない場合は既存の表示を保ち、同一区画へ連続で再要求しない", async (t) => {
  const h = harness(t, () => {
    throw Error("offline");
  });
  const box = near("14018-6934");
  h.lookup(box, [[]]);
  await h.tick();
  assert.equal(h.redraws(), 1);
  h.lookup();
  assert.equal(h.lookup(box, [[]]), undefined);
  await h.tick();
  assert.equal(h.calls.length, 1);
});

test("名護と密集市街地を実ファイルで再生し、移動・再拡大・復帰時に同一区画を再利用する", async (t) => {
  // Canvas and terrain are stubs. The real street window, decoders, overlay
  // cache and mesh lifecycle run without a WebGL context.
  const { Mesh, Scene, OrthographicCamera } = await import("three");
  const { streetDetail } = await import("../street-detail.ts");
  const { left, top } = bounds("14018-6934");
  const cam = new OrthographicCamera(-4, 4, 6, -6, 0.01, 80);
  cam.up.set(0, 0, -1);
  cam.position.set(left + 16, 14, top + 16);
  cam.lookAt(left + 16, 0, top + 16);
  cam.updateMatrixWorld(true);
  const context = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => {}) });
  const globals = {
    window: { setTimeout },
    document: { createElement: () => ({ getContext: () => context }) },
  };
  const events = [];
  globals.fetch = async (url) => {
    events.push(url);
    return new Response(readFileSync("public/" + url.slice(2)));
  };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const canvas = { width: 390, height: 720, dataset: {} };
  const mesh = new Mesh(),
    scene = new Scene();
  const cells = [{ surface: mesh, features: { data: {}, build: [] } }];
  let resume,
    prepared = 0;
  const detail = streetDetail(
    { areas: {}, roads: [] },
    scene,
    () => resume?.(),
    (rows) => {
      prepared = rows.length;
      return new Mesh();
    },
  );
  const draw = (moving = false, photo = false, flat = false) =>
    detail.draw(cam, 0.012, 0, cells, canvas, moving, photo, flat);
  const next = () =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("Missing redraw")), 12000);
      resume = () => {
        clearTimeout(timer);
        resume = undefined;
        resolve();
      };
    });
  assert.equal(draw(true), false);
  assert.equal(draw(false, true), false);
  assert.deepEqual(events, []);
  const base = next();
  assert.equal(draw(), false);
  await base;
  const supplement = next();
  assert.equal(draw(), true);
  assert.equal(canvas.dataset.streetState, "ready");
  assert.equal(canvas.dataset.gsiExtra, "0");
  const prior = Number(canvas.dataset.lots);
  await supplement;
  assert.equal(draw(), true);
  assert.ok(Number(canvas.dataset.gsiExtra) > 0);
  assert.equal(prepared, prior + Number(canvas.dataset.gsiExtra));
  assert.equal(Number(canvas.dataset.lots), prepared);
  assert.equal(scene.children.length, 1);
  assert.equal(mesh.children.length, 1);
  assert.deepEqual(events, [
    "./streets/14018-6934.bin",
    "./settlements/3504-1733.bin",
  ]);
  draw(false, false, true);
  assert.equal(scene.children[0].visible, false);
  assert.equal(draw(false, true), false);
  assert.equal(canvas.dataset.gsiExtra, "0");
  assert.equal(scene.children.length, 0);
  assert.equal(mesh.children.length, 0);
  detail.clear();

  // The 21.12-unit padded window in this district is over budget.
  // Reuse the same pair of street files and a single settlement file.
  events.length = 0;
  cam.left = cam.bottom = -8;
  cam.right = cam.top = 8;
  cam.updateProjectionMatrix();
  const aim = (x) => {
    cam.position.set(x, 14, 412);
    cam.lookAt(x, 0, 412);
    cam.updateMatrixWorld(true);
  };
  aim(-428);
  draw();
  while (canvas.dataset.streetState === "loading") {
    await next();
    draw();
  }
  assert.equal(canvas.dataset.streetState, "ready");
  const original = Number(canvas.dataset.lots);
  await next();
  draw();
  const first = Number(canvas.dataset.gsiExtra);
  assert.equal(canvas.dataset.gsiLimited, "true");
  assert.ok(first > 0 && first <= 850);
  assert.equal(prepared, original + first);
  const still = scene.children[0];
  draw();
  assert.equal(scene.children[0], still);
  // Even inside the normal raster reuse margin, refresh a cropped set once
  // after a camera change. Never rebuild the layer during the gesture.
  aim(-427.85);
  draw(true);
  assert.equal(scene.children[0], still);
  draw();
  assert.notEqual(scene.children[0], still);
  assert.equal(scene.children.length, 1);
  assert.equal(canvas.dataset.gsiLimited, "true");
  assert.ok(Number(canvas.dataset.gsiExtra) > 0);
  aim(-428);
  cam.zoom = 2;
  cam.updateProjectionMatrix();
  draw();
  assert.equal(canvas.dataset.gsiLimited, "false");
  assert.ok(Number(canvas.dataset.gsiExtra) > 0);
  cam.zoom = 1;
  cam.updateProjectionMatrix();
  draw();
  assert.equal(canvas.dataset.gsiLimited, "true");
  assert.equal(Number(canvas.dataset.gsiExtra), first);
  assert.equal(prepared, original + first);
  assert.deepEqual(events.sort(), [
    "./settlements/3500-1739.bin",
    "./streets/14002-6956.bin",
    "./streets/14002-6957.bin",
  ]);
  detail.clear();
  assert.equal(scene.children.length, 0);
  assert.equal(mesh.children.length, 0);
});
