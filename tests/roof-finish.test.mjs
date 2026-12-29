import test from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { Vector2, Vector3, Color } from "three";
import { readSettlement } from "../drive/settlements.ts";
import {
  roofFinish,
  readFinishes,
  attachFinishes,
  districtFinishes,
} from "../drive/roof-finish.ts";
import { roofPlan, emitPitch } from "../drive/roof-pitch.ts";
const json = (p) => JSON.parse(readFileSync(p));
const raw = (dir, k) =>
  gunzipSync(readFileSync("public/" + dir + "/" + k + ".bin"));
const data = (dir, k) => JSON.parse(raw(dir, k));
const study = json("scripts/roof-finish-audit.json");
const index = json("drive/roof-finish.json");
const survey = json("drive/settlements.json");
const plateau = json("scripts/plateau-audit.json");
function groups(key) {
  return [
    data("blocks", key),
    data("frontage", key)[1],
    survey[key]
      ? readSettlement(
          Uint8Array.from(raw("settlements", key)).buffer,
          key,
          survey[key],
          () => {},
        )
      : [],
  ];
}
function inspect(b, obs, plan) {
  const shape = [];
  for (let i = 1; i < b.length; i += 2)
    shape.push(new Vector2(b[i] / 128, b[i + 1] / 128));
  const high = (b[0] - plan.rise) / 69;
  assert.ok(high * 69 >= 2.56 * Math.max(1, Math.round(b[0] / 3.35)) - 1e-6);
  const tri = [];
  let maximum = 0,
    area = 0;
  emitPitch(
    plan,
    obs,
    shape,
    high,
    new Color("#cc7354"),
    (x, y, z, c, u, v, id) => {
      assert.ok([x, y, z, c.r, c.g, c.b, id, u, v].every(Number.isFinite));
      const vtx = new Vector3(x, y, z);
      assert.ok(y >= high - 1e-7 && y <= b[0] / 69 + 1e-7);
      maximum = Math.max(maximum, y);
      tri.push([vtx, id]);
      if (tri.length !== 3) return;
      const [[a, k], [d, l], [e, m]] = tri.splice(0);
      assert.ok(k === l && l === m, "one shader region per triangle");
      const n = d.sub(a).cross(e.sub(a));
      assert.ok(n.length() > 1e-9, "nondegenerate geometry");
      if (k < -1) area += Math.abs(n.y) * 0.5;
    },
  );
  assert.equal(tri.length, 0);
  assert.ok(Math.abs(maximum * 69 - b[0]) < 1e-6);
  const base =
    Math.abs(shape.reduce((a, q, i) => a + q.cross(shape[(i + 1) % 4]), 0)) *
    0.5;
  assert.ok(area >= base && area < base * 1.4, "eaves cover the footprint");
}
test("全区画で観測・推定とPLATEAUを区別し、棟と元の高さを一致させる", () => {
  assert.deepEqual(
    readdirSync("public/roof-finish").sort(),
    Object.keys(index)
      .sort()
      .map((k) => k + ".bin"),
  );
  assert.equal(Object.keys(study.additionalInput).length, 260);
  assert.deepEqual(study.missingTiles, []);
  let total = 0,
    photo = 0,
    mapped = 0,
    estimated = 0,
    measured = 0;
  for (const [key, n] of Object.entries(index)) {
    const bytes = raw("roof-finish", key);
    assert.equal(
      createHash("sha256").update(bytes).digest("hex"),
      study.files[key].sha256,
    );
    const tile = readFinishes(key, JSON.parse(bytes));
    let count = 0;
    groups(key).forEach((rows, src) => {
      const matches = attachFinishes(tile, src, rows);
      assert.equal(matches.length, tile[2 + src]?.[2]?.length / 4 || 0);
      count += matches.length;
      for (let i = 0; i < rows.length; i++) {
        const b = rows[i],
          obs = roofFinish(b);
        if (!obs) continue;
        const pl = roofPlan(b);
        if (obs.photo > 0) photo++;
        if (src === 0 && i < (plateau[key]?.rows || 0)) {
          assert.equal(pl, undefined);
          assert.equal(obs.form, 0);
          assert.equal(obs.wall, -1);
          assert.ok(obs.photo > 0);
          measured++;
        }
        if (pl) {
          if (obs.form === 6) estimated++;
          else mapped++;
          inspect(b, obs, pl);
        }
      }
    });
    assert.equal(count, n);
    total += count;
  }
  assert.deepEqual(
    { total, photo, mapped, estimated, measured },
    { total: 69421, photo: 69152, mapped: 52, estimated: 72, measured: 26868 },
  );
});
test("区画や配列が古いときは別の建物に色を割り当てない", () => {
  const key = "3500-1738";
  const original = data("roof-finish", key);
  const rows = groups(key)[0];
  const tile = readFinishes(key, original);
  assert.throws(() => readFinishes(key, [1, "別区画", ...tile.slice(2)]));
  assert.throws(() => readFinishes(key, [1, key, null, null, null]));
  const broken = structuredClone(tile);
  broken[2][2][0] = -1;
  assert.throws(() => readFinishes(key, broken));
  broken[2][2][0] = tile[2][2][0];
  broken[2][2][2] = 19 << 6;
  assert.throws(() => readFinishes(key, broken));
  assert.equal(attachFinishes(tile, 0, rows.slice(0, -1)).length, 0);
  rows[0][1] += 0.12;
  assert.equal(attachFinishes(tile, 0, rows).length, 0);
  assert.ok(rows.every((b) => roofFinish(b) === undefined));
});
test("欠測・破損・遅着しても建物の配列はそのまま。後から到着する補助データも1回ずつ反映", async (t) => {
  const key = "3459-1762",
    body = readFileSync("public/roof-finish/" + key + ".bin");
  const batches = groups(key),
    before = structuredClone(batches);
  let resolve;
  const gate = new Promise((r) => {
    resolve = r;
  });
  const mock = t.mock.method(globalThis, "fetch", () => gate);
  const touched = [];
  const load = districtFinishes(key, (rows) => touched.push(...rows));
  for (const i of [0, 1, 2]) load.add(i, batches[i]);
  assert.equal(touched.length, 0);
  resolve(new Response(body));
  await load.ready;
  assert.equal(touched.length, index[key]);
  assert.equal(new Set(touched).size, touched.length);
  assert.deepEqual(batches, before);
  mock.mock.mockImplementation(() => Promise.resolve(new Response(body)));
  const second = districtFinishes(key);
  await second.ready;
  for (const i of [2, 0, 1]) second.add(i, before[i]);
  assert.equal(before.flat().filter(roofFinish).length, index[key]);
  for (const reply of [
    () => Promise.reject(new Error("offline")),
    () => Promise.resolve(new Response("bad")),
  ]) {
    mock.mock.mockImplementation(reply);
    const u = districtFinishes(key);
    const copy = groups(key);
    for (const i of [0, 1, 2]) u.add(i, copy[i]);
    await u.ready;
    assert.ok(copy.flat().every((row) => !roofFinish(row)));
  }
});
test("折れた外形・ほぼ一直線の角・高層棟・平屋根は傾斜を推定しない", () => {
  const shape = [7, 0, 0, 22, 0, 22, 16, 0, 16];
  assert.equal(roofPlan(shape, { form: 1 }), undefined);
  assert.equal(roofPlan(shape, { form: 3, across: false }).order, 0);
  assert.equal(roofPlan(shape, { form: 3, across: true }).order, 1);
  for (const b of [
    [6, 0, 0, 12, 0, 8, 22, 4, 3],
    [3, 0, 0, 5, 2, 12, 4, 12, 9],
    [3, 1, 1, 5, 2, 4, 4],
    [37, ...shape.slice(1)],
  ]) {
    assert.equal(roofPlan(b, { form: 6 }), undefined);
  }
});
