import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { Vector2 } from "three";
import {
  attachShelters,
  shelter,
  readShelters,
  extraShelters,
} from "../drive/open-sided.ts";
import { openShell } from "../drive/open-shell.ts";
import { markSurvey, appearance } from "../drive/frontage.ts";

const json = (path) => JSON.parse(readFileSync(path));
const index = json("drive/shelter-survey.json");
const audit = json("scripts/shelter-audit.json");
const plateau = json("scripts/plateau-audit.json");
const bytes = readFileSync("public/street-shelters.bin");
const raw = new Uint8Array(gunzipSync(bytes));
const hash = (data) => createHash("sha256").update(data).digest("hex");
const block = (key) =>
  JSON.parse(gunzipSync(readFileSync("public/blocks/" + key + ".bin")));

function exercise(row, source, slope) {
  const site = shelter(row);
  assert.equal(site.source, source);
  const ring = [];
  for (let j = 1; j < row.length; j += 2)
    ring.push(new Vector2(row[j] / 128, row[j + 1] / 128));
  const edges = ring.map((p, i) => p.distanceTo(ring[(i + 1) % ring.length]));
  const longest = edges.indexOf(Math.max(...edges));
  const foot = ring[0];
  const sample = (x, z) => slope * (x - foot.x - 0.7 * (z - foot.y));
  let n = 0,
    posts = 0,
    ground = 0,
    detail = 0,
    top = -Infinity;
  const complete = openShell(
    site,
    ring,
    longest,
    16278,
    sample,
    (x, y, z, c, u, v, id) => {
      if (!Number.isFinite(x + y + z + u + v + c.r + c.g + c.b + id) || id >= 0)
        assert.fail("invalid roof vertex");
      top = Math.max(top, y);
      if (y <= sample(x, z)) ground++;
      n++;
    },
    (a, b) => {
      // Collision may follow the individual supports only.
      assert.ok(a.distanceTo(b) * 69 < 0.59);
      posts++;
    },
    () => {
      detail = n;
    },
  );
  assert.ok(complete);
  assert.equal(n % 3, 0);
  assert.ok(detail > 0 && detail <= n && detail % 3 === 0);
  assert.ok((posts >= 8 && ground > 0) || site.attachedTo);
  assert.equal(posts % 4, 0);
  const expected = site.attachedTo
    ? sample(site.attachedTo[1] / 128, site.attachedTo[2] / 128)
    : source === "gsi"
      ? Math.max(...ring.map((p) => sample(p.x, p.y)))
      : 0;
  assert.ok(Math.abs((top - expected) * 69 - site.height) < 1e-6);
  return n / 3;
}

test("那覇の無壁舎は同じPLATEAU行だけに対応し、接する張り出しも壁にしない", () => {
  const result = {};
  let attached = 0;
  for (const [key, data] of Object.entries(index.plateau)) {
    const rows = block(key);
    markSurvey(key, rows);
    const kinds = new Set();
    for (let i = 0; i < data.length; i += 3) {
      const id = data[i],
        b = rows[id],
        type = shelter(b);
      assert.ok(id < plateau[key].rows);
      assert.equal(appearance(b, 0).plateau, true);
      assert.equal(type.source, "plateau");
      assert.equal(type.height, b[0]);
      assert.equal(type.concrete, (data[i + 2] & 3) === 1);
      const label = type.sturdy ? "堅ろう無壁舎" : "普通無壁舎";
      result[label] = (result[label] ?? 0) + 1;
      if (type.attachedTo) {
        assert.equal(shelter(type.attachedTo).source, "plateau");
        assert.equal(type.attachedTo[0], b[0]);
        attached++;
      }
      for (const slope of [0, -0.065, 0.065]) exercise(b, "plateau", slope);
      kinds.add(id);
    }
    assert.equal(kinds.size, data.length / 3);
    const other = rows.find((_, i) => i < plateau[key].rows && !kinds.has(i));
    assert.equal(shelter(other), undefined);
    // A mismatched suffix must also invalidate the correctly matching prefix.
    const stale = block(key),
      end = data.at(-3);
    stale[end][3]++;
    assert.equal(attachShelters(key, stale, plateau[key].rows), 0);
    assert.equal(shelter(stale[data[0]]), undefined);
  }
  assert.equal(
    attached,
    Object.values(index.adjacent).reduce(
      (s, a) => s + Object.keys(a).length,
      0,
    ),
  );
  assert.deepEqual(result, { 普通無壁舎: 34, 堅ろう無壁舎: 68 });
});

test("地理院の屋根の全区画を展開し、座標・区分・出典と圧縮前のファイルを照合", () => {
  assert.equal(hash(raw), audit.rawSha256);
  assert.equal(
    hash(readFileSync("drive/shelter-survey.json")),
    audit.indexSha256,
  );
  assert.equal(raw.length, index.bytes);
  const counts = { 3111: 0, 3112: 0 };
  const keys = new Set(json("map-index.json"));
  let n = 0;
  for (const [key, [offset, count]] of Object.entries(index.cells)) {
    assert.ok(keys.has(key));
    const roofs = readShelters(raw.buffer, key);
    assert.equal(n, offset);
    assert.equal(roofs.length, count);
    for (const row of roofs) {
      const type = shelter(row);
      assert.equal(type.source, "gsi");
      assert.ok(type.height >= 2.6 && type.height <= 5);
      assert.equal(appearance(row, 0).plateau, false);
      counts[type.sturdy ? 3112 : 3111]++;
      assert.equal(row.length, 9);
      for (let j = 1; j < row.length; j++)
        assert.ok(row[j] > 0 && row[j] < 16384 && Number.isInteger(2 * row[j]));
      if (n % 127 === 0) exercise(row, "gsi", 0.06);
      n++;
    }
  }
  assert.equal(8 + 16 * n, raw.length);
  assert.deepEqual(counts, audit.gsi.counts);
  assert.deepEqual(readShelters(raw.buffer, "toString"), []);
  const first = Object.keys(index.cells)[0];
  for (const pos of [0, 4, 8, 9, 23]) {
    const copy = raw.slice();
    copy[pos] ^= 128;
    assert.throws(() => readShelters(copy.buffer, first));
  }
  assert.throws(() => readShelters(raw.slice(0, -1).buffer, first));
});

test("地理院の屋根は任意。失敗後の再読込と複数区画の同時取得で一度だけ通信", async (t) => {
  const [key, other] = Object.keys(index.cells);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    calls++;
    assert.equal(url, "./street-shelters.bin");
    return calls === 1
      ? new Response(null, { status: 503 })
      : new Response(bytes);
  });
  assert.deepEqual(await extraShelters("unlisted"), []);
  assert.equal(calls, 0);
  assert.deepEqual(await extraShelters(key), []);
  const [a, b] = await Promise.all([extraShelters(key), extraShelters(other)]);
  assert.equal(calls, 2);
  assert.equal(a.length, index.cells[key][1]);
  assert.equal(b.length, index.cells[other][1]);
  assert.equal(shelter(a[0]).source, "gsi");
});
