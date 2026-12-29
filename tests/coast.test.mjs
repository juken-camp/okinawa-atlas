import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { coastField, seaAt, exposedAt } from "../drive/coast.ts";
import { applyShore, edgeMark, shoreRun } from "../drive/shore-material.ts";

const coast = (x, z, X, Z) => ["coast", x, z, X, Z];
const size = 128;
function view(rows, ox = 0, oz = 0) {
  const a = new Uint8Array(size * size * 4);
  coastField(a, size, size, rows, ox, oz);
  return {
    a,
    face(x, z) {
      const i = 4 * ((64 + z - oz) * size + 64 + x - ox);
      return [a[i + 2], a[i + 3]];
    },
    sea: (x, z) => seaAt(a, size, size, x - ox, z - oz),
    dry: (x, z) => exposedAt(a, size, size, x - ox, z - oz),
  };
}
test("鋭角の入江は辺の順・不等長の線分・再配置に左右されない", () => {
  const left = coast(-51, 0, 0, 0),
    right = coast(0, 0, -28, 11);
  const a = view([left, right]);
  assert.deepEqual(a.a, view([right, left]).a);
  assert.ok(!a.sea(9, 12));
  assert.ok(!a.sea(9, -6));
  assert.ok(a.sea(-19, 3));
  const b = view([left, right], 3, -6);
  const split = view([coast(-51, 0, -9, 0), coast(-9, 0, 0, 0), right]);
  for (let x = -29; x <= 20; x++)
    for (let z = -18; z <= 18; z++) {
      assert.equal(a.sea(x, z), b.sea(x, z));
      assert.equal(a.sea(x, z), split.sea(x, z));
    }
  const inverse = view([coast(0, 0, -51, 0), coast(-28, 11, 0, 0)]);
  assert.ok(inverse.sea(9, 12));
  assert.ok(!inverse.sea(-19, 3));
});

test("水際を動かさず、砂・岩・人工岸の地表だけに分類を付け、推定植生を抑える", () => {
  const row = coast(-49, 0, 49, 0),
    rows = [row];
  const prior = view(rows);
  assert.ok(applyShore("a", rows, [1, { a: [edgeMark(rows), "0234567"] }]));
  const current = view(rows);
  const moved = view(rows, 3, 6);
  for (const [i, mask] of [
    [0, 0],
    [255, 255],
    [0, 255],
    [255, 0],
    [255, 0],
    [0, 255],
    [255, 0],
  ].entries()) {
    const x = -42 + i * 14;
    assert.deepEqual(current.face(x, -1), mask);
    assert.deepEqual(moved.face(x, -1), mask);
    assert.equal(current.dry(x, -1), i !== 0);
    assert.equal(current.dry(x, -15), false);
  }
  assert.ok(!current.dry(-28, -5));
  assert.ok(current.dry(-14, -9));
  assert.ok(!current.dry(14, -9));
  assert.ok(!current.dry(72, -5));
  for (let i = 0; i < prior.a.length; i += 4) {
    assert.equal(current.a[i], prior.a[i]);
    assert.equal(current.a[i + 1], prior.a[i + 1]);
  }
  assert.equal(coastField(current.a, size, size, rows, 800, -800), 0);
  assert.ok(!current.a.some(Boolean));
});

test("欠落・形式不一致・別の区画・海岸の並べ替えで属性を流用しない", () => {
  const rows = [coast(-20, -3.25, 5, 0), coast(5, 0, 11, 2)];
  const mark = edgeMark(rows);
  for (const [version, record] of [
    [0, [mark, "2,3"]],
    [1, [mark, "4"]],
    [1, [mark, "2,1"]],
    [1, [mark, "2,a"]],
    [1, [mark, "2," + "3".repeat(41)]],
    [1, null],
    [1, [mark, 4]],
  ]) {
    assert.equal(applyShore("x", rows, [version, { x: record }]), false);
    assert.ok(!rows.some(shoreRun));
  }
  const valid = [1, { x: [mark, "2,3"] }];
  assert.ok(!applyShore("x", [...rows].reverse(), valid));
  assert.ok(!applyShore("y", rows, valid));
  assert.ok(!applyShore("x", [rows[0], coast(5, 0, 11, 2.1)], valid));
  assert.ok(!rows.some(shoreRun));
  assert.ok(applyShore("x", [["tree", 2, 3], ...rows], valid));
  assert.equal(shoreRun(rows[1]), "3");
  assert.ok(!applyShore("x", rows, valid));
});

test("全区画で海岸線・出典別の標本数を照合。区画外・未分類をそのまま保つ", () => {
  const audit = JSON.parse(readFileSync("scripts/shore-materials-audit.json"));
  const packed = readFileSync("public/shore-materials.bin");
  assert.equal(packed.length, audit.bytes);
  assert.ok(packed.length <= 36 * 1024);
  const raw = gunzipSync(packed);
  assert.equal(createHash("sha256").update(raw).digest("hex"), audit.digest);
  const data = JSON.parse(raw);
  assert.deepEqual(
    Object.keys(data[1]).sort(),
    Object.keys(audit.sections).sort(),
  );
  const classes = Array(8).fill(0);
  let total = 0;
  const pages = new Set(JSON.parse(readFileSync("drive/wayside.json")));
  for (const k of JSON.parse(readFileSync("map-index.json"))) {
    if (!data[1][k] && !pages.has(k)) continue;
    const rows = JSON.parse(
      gunzipSync(readFileSync("public/wayside/" + k + ".bin")),
    );
    assert.equal(applyShore(k, rows, data), !!data[1][k], k);
    let count = 0,
      n = 0,
      assigned = 0;
    for (const row of rows) {
      if (row[0] !== "coast") continue;
      count++;
      const [, x, z, X, Z] = row;
      const steps = Math.min(
        40,
        Math.max(1, Math.ceil(Math.sqrt((X - x) ** 2 + (Z - z) ** 2) / 10)),
      );
      const code = shoreRun(row) ?? "0";
      assert.ok(code.length === 1 || code.length === steps);
      n += steps;
      for (const c of code.length === 1 ? code.repeat(steps) : code) {
        classes[+c]++;
        assigned += Number(c !== "0");
      }
    }
    if (data[1][k]) assert.deepEqual([count, n, assigned], audit.sections[k]);
    else assert.equal(assigned, 0);
    total += count;
  }
  assert.equal(total, audit.shorePaths);
  assert.equal(
    classes.reduce((a, b) => a + b),
    audit.sampleCount,
  );
  assert.deepEqual({ ...classes }, audit.classes);
});

test("島を渡って戻る、向きを変える、斜めに進む。再利用と全再描画は全画素が同じ", () => {
  const data = JSON.parse(
    gunzipSync(readFileSync("public/shore-materials.bin")),
  );
  const dest = new Uint8Array(size * size * 4),
    state = {};
  const expected = new Uint8Array(dest.length);
  for (const key of ["3496-1739", "3473-1757", "3500-1738", "3496-1739"]) {
    let rows = JSON.parse(
      gunzipSync(readFileSync("public/wayside/" + key + ".bin")),
    );
    const first = rows.find(([name]) => name === "coast");
    function compare(x, z) {
      const count = coastField(expected, size, size, rows, x, z);
      assert.equal(coastField(dest, size, size, rows, x, z, state), count);
      assert.deepEqual(dest, expected, key + " " + x + "," + z);
    }
    const x = Math.round(first[1]),
      z = Math.round(first[2]);
    compare(x, z);
    assert.ok(applyShore(key, rows, data));
    rows = rows.slice();
    for (const [dx, dz] of [
      [0, 0],
      [0, 0],
      [0, 3],
      [-6, -3],
      [33, 15],
      [0, 0],
      [30, 0],
      [-24, 45],
      [-24, -48],
      [35.5, 0],
      [0, 0],
      [128, 40],
      [0, 0],
      [20000, 13000],
      [0, 0],
    ]) {
      compare(x + dx, z + dz);
    }
  }
});

test("水域の側は等距離の線に違う材質が付いても変えない", () => {
  const rows = [coast(-18, -4, 20, -4), coast(-18, 5, 20, 5)];
  const old = view(rows);
  assert.ok(applyShore("x", rows, [1, { x: [edgeMark(rows), "4,2"] }]));
  const after = view(rows);
  assert.equal(old.sea(2, 0), after.sea(2, 0));
});
