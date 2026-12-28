import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as T from "three";
import { pedestrians, readCasts } from "../drive/pedestrians.ts";
import { garmentParts } from "../drive/garments.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  castSize,
  walkFlow,
  walkingDistance,
  walkingStation,
  walkingLine,
} from "../drive/walk-flow.ts";
import { walkingRoom } from "../drive/walk-yield.ts";

test("早送り・逆シーク・遠い島でも同じ歩行位相に戻り、同方向の歩行者が追い抜けない", () => {
  for (const seed of [0, 1, 333, 4095]) {
    const walkers = walkFlow(seed);
    assert.equal(walkers.length, castSize);
    assert.deepEqual(walkFlow(seed), walkers);
    for (const t of [0, 2, 77, 197.1, 1801.45, 8301, 11700, 56928, -133]) {
      const station = t * 2.12;
      const lanes = [[], [], [], []];
      walkers.forEach((w, id) => {
        const at = (seconds) =>
          walkingStation(w, walkingDistance(w, seconds), station);
        const x = at(t),
          v = (at(t + 0.01) - x) / 0.01;
        const later = at(t + 600);
        assert.ok(Number.isFinite(later));
        assert.equal(at(t), x);
        if (Math.abs(x - station) > 72) return;
        assert.ok(v * w.dir > 0.88 && v * w.dir < 1.54);
        assert.ok(
          Math.abs(walkingStation(w, walkingDistance(w, t), station + 22) - x) <
            1e-9,
        );
        lanes[id % 4].push(x);
      });
      for (const lane of lanes) {
        lane.sort((a, b) => a - b);
        for (let i = 1; i < lane.length; i++)
          assert.ok(lane[i] - lane[i - 1] >= 3.59);
      }
    }
  }
});

test("向かい合う歩行者の肩がぶつからない間隔を取り、狭い道でははみ出さない", () => {
  for (const w of [1.4, 1.9, 2.5, 3, 4.5, 8.2])
    for (let m = -15; m < 45; m += 0.4) {
      const left = walkingLine(w, 1, m, 0);
      const right = walkingLine(w, -1, m, 3);
      if (w >= 2.6) {
        assert.ok(right - left > 0.76);
        assert.ok(left > w / 2 + 0.4 && right < w / 2 + 1.49);
      } else assert.ok(left < w / 2 && right < w / 2);
    }
});

test("街路樹や長い塀を手前からよけ、同じ地点では往復の両方向で同じ空間を使う", () => {
  const room = walkingRoom();
  const test = (side, preferred) => {
    const pos = (x) =>
      room.nudge({ x, z: 0, w: 6, dx: 1, dz: 0 }, side, preferred);
    let previous = preferred;
    const out = [];
    for (let i = -80; i <= 80; i++) {
      const x = i / 20,
        n = pos(x);
      assert.ok(Math.abs(n - previous) < 0.048);
      assert.ok(n >= 3.35 && n <= 4.5);
      assert.ok(Math.hypot(x, n - preferred) >= 0.52);
      out.push(n);
      previous = n;
    }
    assert.equal(pos(-4), preferred);
    assert.equal(pos(4), preferred);
    assert.deepEqual(out.slice().reverse(), out);
  };
  room.reset([], [0, -3.6, 0, 4.2]);
  test(1, 3.6);
  test(-1, 4.2);
  room.reset([-100, -4.5, 100, -4.5], []);
  const p = { x: 1, z: 0, w: 6, dx: 1, dz: 0 };
  assert.ok(room.nudge(p, 1, 4.35) < 4);
  assert.equal(room.nudge(p, -1, 4.35), 4.35);
  room.reset([], []);
  assert.equal(room.nudge(p, 1, 4.35), 4.35);
});
test("曲がり角と狭い足場の側でも候補が通路外に飛び出さない", () => {
  const room = walkingRoom();
  room.reset([-41, 2, -41, 2, -40, 4, -43, -2], [-41.3, 3, -41.8, 3.3]);
  for (const w of [1.5, 2.2, 3, 4.5, 6.6])
    for (const s of [-1, 1])
      for (let i = 0; i < 121; i++) {
        const p = {
          x: -41,
          z: i / 24,
          w,
          dx: Math.cos(i * 0.01),
          dz: Math.sin(i * 0.01),
        };
        const n = room.nudge(p, s, walkingLine(w, s, i, 0));
        assert.ok(Number.isFinite(n));
        if (w < 2.6) assert.ok(n <= w * 0.5 && n >= 0.26);
        else assert.ok(n >= w * 0.5 + 0.35 && n <= w * 0.5 + 1.5);
      }
});

test("4人の服の縫い目を保持し、12姿勢で実際の面に合わせて法線を変える", () => {
  const group = new T.Group();
  const body = Uint8Array.from(
    gunzipSync(readFileSync("public/kokusai/walkers.bin")),
  ).buffer;
  const shadows = readCasts(
    Uint8Array.from(readFileSync("public/kokusai/walker-shadows.bin")).buffer,
  );
  pedestrians(
    group,
    () => 0,
    () => 0,
    () => false,
    new T.MeshBasicMaterial(),
    { body, shadows },
    Array.from({ length: 4 }, () => new T.Texture()),
  );
  assert.equal(group.children.length, 5);
  const raw = new DataView(body);
  let from = 0;
  for (const mesh of group.children.slice(0, 4)) {
    const geom = mesh.geometry;
    const tags = geom.getAttribute("garment").array;
    const verts = raw.getUint32(from, true),
      N = raw.getUint32(from + 4, true);
    assert.equal(tags.length, verts);
    const base = geom.getAttribute("position");
    let upper = 0,
      lower = 0,
      overlap = 0;
    for (let j = 0; j < verts; j++) {
      const original = raw.getUint8(from + 8 + j * 12 + 11);
      assert.equal(tags[j] !== 0, original === 1);
      const y = base.getY(j);
      if (tags[j] === 1) {
        upper++;
        assert.ok(y > 0.78);
        if (y < 0.942) overlap++;
      }
      if (tags[j] === -1) {
        lower++;
        assert.ok(y < 1.05);
      }
    }
    assert.ok(overlap > 0 && upper >= 400 && lower >= 400);
    const full = geom.index.array.subarray(0, N);
    for (let i = 0; i < N; i += 3) {
      assert.equal(tags[full[i]], tags[full[i + 1]]);
      assert.equal(tags[full[i]], tags[full[i + 2]]);
    }
    from += 8 + 12 * verts + 2 * N;
    assert.equal(geom.morphAttributes.position.length, 12);
    const animated = geom.morphAttributes.normal;
    assert.equal(animated.length, 12);
    let altered = 0;
    for (let frame = 0; frame < 12; frame++) {
      const normals = animated[frame],
        shape = geom.morphAttributes.position[frame];
      const reference = new T.BufferGeometry();
      reference.setAttribute("position", shape);
      reference.setIndex(new T.BufferAttribute(full, 1));
      reference.computeVertexNormals();
      assert.equal(normals.count, shape.count);
      assert.ok(normals.normalized);
      for (let j = 0; j < verts; j += 5) {
        const expected = new T.Vector3().fromBufferAttribute(
          reference.getAttribute("normal"),
          j,
        );
        const actual = new T.Vector3().fromBufferAttribute(normals, j);
        assert.ok(expected.distanceTo(actual) < 0.008);
        if (
          actual.distanceTo(
            new T.Vector3().fromBufferAttribute(geom.getAttribute("normal"), j),
          ) > 0.18
        )
          altered++;
      }
      reference.dispose();
    }
    assert.ok(altered > 90);
  }
  assert.equal(from, raw.byteLength);
  assert.throws(() =>
    garmentParts(new Float32Array(6), new Uint8Array([1]), new Uint16Array(3)),
  );
});
