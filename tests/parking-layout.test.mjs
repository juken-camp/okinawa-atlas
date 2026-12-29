import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync as file, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import {
  chooseCars,
  lotId,
  readParking,
  wheelStop,
} from "../drive/parking-layout.ts";
import { clearance } from "../drive/rooftop.ts";
const source = file("public/street/parking.bin");
const raw = Uint8Array.from(gunzipSync(source));
test("敷地の全頂点が配信した版と一致するときだけ駐車枠を使う。各枠、車止めは場内に残る", () => {
  const read = readParking(raw.buffer);
  let groups = 0,
    crowns = 0,
    lots = 0,
    planCount = 0,
    mapped = 0,
    guided = 0,
    inferred = 0,
    bare = 0;
  const ids = new Set();
  for (const key of readdirSync("public/frontage").sort()) {
    if (!key.endsWith(".bin")) continue;
    const [i, j] = key.slice(0, -4).split("-").map(Number);
    const data = JSON.parse(gunzipSync(file("public/frontage/" + key)));
    for (const r of data[3]) {
      const outline = r.map(
        (v, k) => (((k % 2 ? j - 1736 : i - 3504) * 16384 + v) * 69) / 128,
      );
      const id = lotId(outline);
      assert.ok(!ids.has(id));
      ids.add(id);
      const record = read(outline);
      assert.ok(record, key + " " + id);
      assert.equal(read(outline), record);
      if (!lots) assert.equal(read(outline.with(2, outline[2] + 1)), undefined);
      lots++;
      const poly = [];
      for (let k = 0; k < outline.length; k += 2)
        poly.push({ x: outline[k], y: outline[k + 1] });
      for (const t of record.garden) {
        groups++;
        if (t.tall) crowns++;
        assert.ok(clearance(poly, t.x, t.z) > t.radius, key + " green " + id);
        for (const b of record.bays) {
          const u = Math.sin(b.yaw),
            v = Math.cos(b.yaw);
          const x = b.x - t.x,
            z = b.z - t.z;
          const gap = Math.hypot(
            Math.max(0, Math.abs(x * v - z * u) - (b.compact ? 0.89 : 1.05)),
            Math.max(0, Math.abs(x * u + z * v) - (b.compact ? 1.74 : 2.11)),
          );
          assert.ok(gap > t.radius, key + " green to car " + id);
        }
      }
      if (record.stripes.length) planCount++;
      assert.equal(record.stripes.length % 4, 0);
      if (record.mapped > 300) {
        const small = record.bays.filter((b) => b.compact);
        assert.ok(small.length > 40);
        assert.ok(record.bays.length - small.length > 40);
      }
      if (record.mapped) {
        assert.equal(record.stripes.length, record.mapped * 16);
        assert.equal(record.inferred + record.guided + record.stops.length, 0);
      } else {
        for (let k = 0; k < record.stripes.length; k += 2)
          assert.ok(
            clearance(poly, record.stripes[k], record.stripes[k + 1]) > 0.074,
            key + " stripe " + id,
          );
      }
      if (record.unpainted) {
        assert.equal(
          record.stripes.length + record.bays.length + record.stops.length,
          0,
        );
        bare++;
      }
      for (const b of record.bays) {
        const u = Math.sin(b.yaw),
          v = Math.cos(b.yaw);
        const span = b.compact ? 0.89 : 1.05,
          len = b.compact ? 1.74 : 2.11;
        for (const a of [-span, span])
          for (const l of [-len, len])
            assert.ok(
              clearance(poly, b.x + u * l + v * a, b.z + v * l - u * a) > 0.045,
              key + " car " + id,
            );
      }
      for (const b of record.stops)
        assert.ok(clearance(poly, b.x, b.z) > 0.72, key + " stop " + id);
      mapped += record.mapped;
      guided += record.guided;
      inferred += record.inferred;
    }
  }
  assert.equal(lots, new DataView(raw.buffer).getUint16(4, true));
  assert.deepEqual(
    { lots, planCount, mapped, guided, inferred, bare },
    {
      lots: 7937,
      planCount: 5247,
      mapped: 336,
      guided: 42684,
      inferred: 79993,
      bare: 87,
    },
  );
  assert.deepEqual({ groups, crowns }, { groups: 1868, crowns: 512 });
  assert.ok(source.length < 185000);
});
test("欠損・形式の相違、敷地の取り違えを検出。専用枠に演出車を置かない", () => {
  assert.throws(() => readParking(raw.slice(0, -1).buffer));
  assert.throws(() => readParking(raw.with(3, 82).buffer));
  assert.throws(() => readParking(raw.with(10, 128).buffer));
  const lot = [0, 0, 5, 0, 5, 6, 0, 6],
    data = new ArrayBuffer(30),
    v = new DataView(data);
  v.setUint32(0, 0x50414b32);
  v.setUint16(4, 1, true);
  v.setUint32(6, lotId(lot), true);
  v.setUint8(10, 2);
  v.setUint16(11, 1, true);
  v.setUint8(13, 3);
  [4, 4, 25, 4, 25, 41, 4, 41].forEach((n, i) =>
    v.setInt16(14 + 2 * i, n, true),
  );
  const plan = readParking(data)(lot);
  assert.equal(plan.mapped, 1);
  assert.deepEqual(plan.bays, []);
  assert.deepEqual(plan.stops, []);
  assert.deepEqual(
    plan.stripes.slice(0, 4),
    [4, 4, 25, 4].map((x) => (x * 69) / 512),
  );
  assert.throws(() => readParking(new Uint8Array(data).with(13, 6).buffer));
});
test("車止めは傾斜に沿う。段差や急傾斜・高さの欠測時は追加しない", () => {
  const qs = [];
  const batch = {
    quad(...args) {
      qs.push(args);
    },
  };
  for (const h of [() => NaN, (x) => x * 0.3, (x) => (x === 0 ? 0.1 : 0)])
    assert.ok(!wheelStop(batch, 0, 0, 0, 2, h));
  assert.equal(qs.length, 0);
  const floor = (x, z) => 17 + x * 0.02 + z * 0.013;
  assert.ok(wheelStop(batch, 44, -31, 1.6, 2, floor));
  assert.equal(qs.length, 12);
  for (const q of qs)
    for (const [x, y, z] of q.slice(0, 4)) {
      const off = y - floor(x, z);
      assert.ok(off < 0.119 && off >= -0.028);
      assert.ok(Math.hypot(x - 44, z + 31) < 1.004);
    }
});

test("前回の視界で空いていた枠に更新のたび車が現れない。道路との競合、長距離移動、予算変更は再評価する", () => {
  const points = Array.from({ length: 50 }, (_, i) => ({
    seed: Math.imul(i + 1, 0x9e3779b1) >>> 0,
    x: (i - 21) * 2.5,
    z: 14,
    yaw: 0,
  }));
  const car = () => true;
  const old = chooseCars(points, 0, 0, 3, 12, car).frame;
  assert.equal(old.slots.size, 15);
  const moved = chooseCars(points, 7, 0, 3, 12, car, old);
  for (const p of points)
    if (Math.hypot(p.x, p.z) < 38 && !old.slots.has(p.seed))
      assert.ok(!moved.frame.slots.has(p.seed));
  const primary = points[21].seed;
  assert.ok(old.slots.has(primary) && moved.frame.slots.has(primary));
  const removed = chooseCars(
    points,
    7,
    0,
    3,
    12,
    (p) => p.seed !== primary,
    old,
  );
  assert.ok(!removed.frame.slots.has(primary));
  assert.deepEqual(
    chooseCars(points, 80, 0, 3, 12, car, old),
    chooseCars(points, 80, 0, 3, 12, car),
  );
  assert.deepEqual(
    chooseCars(points, 9, 0, 6, 24, car, old),
    chooseCars(points, 9, 0, 6, 24, car),
  );
  const direct = chooseCars(points, 9, 0, 3, 0, car, old);
  assert.equal(direct.frame.slots.size, 3);
  assert.equal(direct.distant, 0);
  assert.ok(moved.frame.slots.size <= 15 && moved.distant <= 12);
  assert.ok(old.slots.size === 15);
});

test("素材到着時の再計算でも、今通過した枠の空き状態を保つ", () => {
  const spaces = [
    { x: 1, z: 10, seed: 1, yaw: 0 },
    { x: 36, z: 1, seed: 2, yaw: 0 },
  ];
  const base = chooseCars(spaces, 0, 0, 1, 1, (p) => p.seed === 1).frame;
  let active = base;
  for (let i = 0; i < 5; i++) {
    active = chooseCars(spaces, -15, 0, 1, 1, () => true, active).frame;
    assert.deepEqual([...active.slots], [1]);
    assert.deepEqual(active.approach, { x: 0, z: 0 });
  }
  const next = chooseCars(spaces, -26, 0, 1, 1, () => true, active);
  assert.ok(next.frame.slots.has(2));
});
