import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { readSettlement } from "../drive/settlements.ts";
import { appearance, attachSurvey } from "../drive/frontage.ts";
import { buildingSeed } from "../drive/elevations.ts";
const json = (p) => JSON.parse(readFileSync(p));
const audit = json("scripts/settlements-audit.json");
const districts = json("drive/settlements.json");
function readTile(k) {
  const file = readFileSync("public/settlements/" + k + ".bin");
  const summary = audit.files[k];
  assert.equal(districts[k], summary[0]);
  assert.equal(file.length, summary[1]);
  assert.equal(createHash("sha256").update(file).digest("hex"), summary[2]);
  const raw = gunzipSync(file);
  return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
}
test("島別の地理院建物を全件復号し、精度・外形・向きと出典を検査", () => {
  const keys = new Set(json("map-index.json"));
  assert.deepEqual(
    Object.keys(districts).sort(),
    Object.keys(audit.files).sort(),
  );
  assert.deepEqual(
    readdirSync("public/settlements").sort(),
    Object.keys(districts)
      .map((k) => k + ".bin")
      .sort(),
  );
  assert.equal(Object.keys(audit.inputs).length, 1283);
  assert.equal(Object.keys(districts).length, 86);
  assert.equal(audit.stats.saved, 115062);
  assert.equal(audit.stats.facing, 89364);
  let count = 0,
    fronts = 0;
  const areas = json("tiles.json").map((t) => [...t, 0]);
  for (const [key, n] of Object.entries(districts)) {
    assert.ok(keys.has(key));
    const [a, b] = key.split("-").map(Number);
    const owned = areas.find(
      ([x, y, w, h]) =>
        x * 2 <= a && a < 2 * x + w / 128 && 2 * y <= b && b < 2 * y + h / 128,
    );
    assert.ok(owned, key);
    owned[4] += n;
    const original = readTile(key);
    const rows = attachSurvey(original, key);
    assert.equal(rows.length, n);
    const seen = new Set();
    for (const r of rows) {
      const style = appearance(r, buildingSeed(r));
      assert.ok(
        style.surveyed && style.regional && !style.schoolArea && !style.plateau,
      );
      if (style.edge >= 0) fronts++;
      const coords = r.slice(1);
      assert.ok(
        coords.length >= 6 &&
          coords.length % 2 === 0 &&
          coords.every((v) => v > 0 && v < 16384 && Number.isInteger(2 * v)),
      );
      let area = 0;
      const extent = coords.length;
      for (let i = 0; i < extent; i += 2) {
        const j = (i + 2) % extent;
        const [ax, az, bx, bz] = [
          coords[i],
          coords[i + 1],
          coords[j],
          coords[j + 1],
        ];
        area += ax * bz - bx * az;
        if (i / 2 === style.edge)
          assert.ok((Math.hypot(ax - bx, az - bz) * 69) / 128 >= 4);
      }
      area = Math.abs(area) * 0.5 * (69 / 128) ** 2;
      assert.ok(area >= 17 && area <= 2400);
      assert.equal(r[0], (area >= 305 ? 3 : area >= 85 ? 2 : 1) * 3.3);
      const id = coords.join(",");
      assert.ok(!seen.has(id));
      seen.add(id);
    }
    count += n;
  }
  assert.ok(areas.every((a) => a[4] > 0));
  assert.equal(count, audit.stats.saved);
  assert.equal(fronts, audit.stats.facing);
});
test("別区画・欠落・不正な階数と始点・余分な末尾を拒否する", () => {
  const key = Object.keys(districts)[0],
    buf = readTile(key),
    n = districts[key];
  const parse = (a, k = key, c = n) => readSettlement(a, k, c, () => {});
  assert.throws(() => parse(buf, "0-0"));
  assert.throws(() => parse(buf, key, n + 1));
  assert.throws(() => parse(buf.slice(0, -1)));
  const extra = new Uint8Array(buf.byteLength + 1);
  extra.set(new Uint8Array(buf));
  assert.throws(() => parse(extra.buffer));
  for (const [i, v] of [
    [12, 2],
    [13, 8],
    [14, 220],
  ]) {
    const a = buf.slice(0);
    new Uint8Array(a)[i] = v;
    assert.throws(() => parse(a));
  }
  const a = buf.slice(0);
  new DataView(a).setUint16(15, 0, true);
  assert.throws(() => parse(a));
});
