import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as T from "three";
import { actorChecksum } from "../drive/actor-surface.ts";
import { headDetail, readHeadDetail } from "../drive/head-finish.ts";
import { pedestrians, readCasts } from "../drive/pedestrians.ts";

const asset = (name) =>
  Uint8Array.from(readFileSync("public/kokusai/" + name)).buffer;
const packed = asset("walker-skin.bin");
const source = asset("walkers.bin");
const body = Uint8Array.from(gunzipSync(new Uint8Array(source))).buffer;
const record = readHeadDetail(body, packed);
const meshes = new DataView(body);

test("顔の法線だけを補う小さな別ファイル。服や髪と部品番号は変更しない", () => {
  assert.equal(record.length, 4);
  assert.ok(packed.byteLength <= 13 * 1024);
  let base = 0;
  for (const [style, changes] of record.entries()) {
    const n = meshes.getUint32(base, true),
      count = meshes.getUint32(base + 4, true);
    const tags = Uint8Array.from({ length: n }, (_, i) =>
      meshes.getUint8(base + 8 + i * 12 + 11),
    );
    const detail = headDetail(tags, changes);
    const plain = headDetail(tags);
    let fixed = 0;
    const index = new Uint16Array(body, base + 8 + n * 12, count);
    for (let t = 0; t < count; t += 3) {
      assert.equal(tags[index[t]], tags[index[t + 1]]);
      assert.equal(tags[index[t]], tags[index[t + 2]]);
    }
    for (let i = 0; i < n; i++) {
      const k = 4 * i;
      assert.equal(detail[k + 3], tags[i]);
      assert.equal(plain[k + 3], tags[i]);
      assert.equal(Math.hypot(plain[k], plain[k + 1], plain[k + 2]), 0);
      const strength = Math.hypot(detail[k], detail[k + 1], detail[k + 2]);
      if (!strength) continue;
      fixed++;
      assert.equal(tags[i], 0);
      assert.ok(
        meshes.getInt16(base + 8 + 12 * i + 2, true) >
          (style % 2 ? 13710 : 14710),
      );
      assert.ok(strength >= 5 && strength < 97);
    }
    assert.equal(changes.length, 5 * fixed);
    assert.ok(fixed >= 500 && fixed <= 750);
    base += 8 + n * 12 + 2 * count;
  }
  assert.equal(base, body.byteLength);
});

test("切り詰め・旧版・範囲違い・重複・過大な補正は全員元の陰影へ戻す", () => {
  const changed = (fn, update = true) => {
    const bytes = packed.slice(0),
      view = new DataView(bytes);
    fn(view);
    if (update)
      view.setUint32(4, actorChecksum(body, new Uint8Array(bytes, 8)), true);
    return bytes;
  };
  for (const bad of [
    undefined,
    packed.slice(0, 7),
    packed.slice(0, -1),
    new ArrayBuffer(16385),
    changed((v) => v.setUint16(9, 19, true), false),
    changed((v) => v.setUint16(8, 1, true)),
    changed((v) => v.setUint16(10, 65535, true)),
    changed((v) => v.setUint16(12, 65535, true)),
    changed((v) => v.setUint16(17, v.getUint16(12, true), true)),
    changed((v) => v.setInt8(16, -127)),
  ])
    assert.deepEqual(readHeadDetail(body, bad), []);
  const stale = body.slice(0);
  new Uint8Array(stale)[122] ^= 1;
  assert.deepEqual(readHeadDetail(stale, packed), []);
});

function rig(actors, invalidate) {
  const group = new T.Group();
  pedestrians(
    group,
    () => 0,
    () => 0,
    () => false,
    new T.MeshBasicMaterial(),
    actors,
    Array.from({ length: 4 }, () => new T.Texture()),
    undefined,
    invalidate,
  );
  return group.children.slice(0, 4).map(({ geometry: g }) => g);
}

test("遅い法線と接触影は互いに待たない。終了した下見には書き込まない", async (t) => {
  let deliver;
  const wait = new Promise((ok) => {
    deliver = ok;
  });
  t.mock.method(globalThis, "fetch", async (file) => {
    if (file.endsWith("walker-skin.bin")) return wait;
    return new Response(asset(file.split("/").at(-1)));
  });
  const { loadActors } = await import("../drive/pedestrians.ts?test-details");
  const data = await loadActors();
  await data.lighting;
  assert.equal(data.shade.length, 4);
  assert.deepEqual(data.heads, []);
  let active = 0,
    stale = 0;
  const a = rig(data, () => active++),
    b = rig(data, () => stale++);
  b[0].dispose();
  deliver(new Response(packed));
  await data.detail;
  assert.equal(stale, 0);
  assert.equal(active, 1);
  const c = rig(await loadActors(), () => active++);
  const original = rig(
    { body, shadows: readCasts(asset("walker-shadows.bin")) },
    () => {},
  );
  for (let i = 0; i < 4; i++) {
    assert.equal(a[i].attributes.headFinish.version, 1);
    assert.notDeepEqual(
      a[i].attributes.headFinish.array,
      b[i].attributes.headFinish.array,
    );
    assert.deepEqual(
      a[i].attributes.headFinish.array,
      c[i].attributes.headFinish.array,
    );
    assert.deepEqual(
      b[i].attributes.headFinish.array,
      original[i].attributes.headFinish.array,
    );
    assert.deepEqual(
      a[i].attributes.finish.array,
      b[i].attributes.finish.array,
    );
    assert.deepEqual(a[i].index.array, original[i].index.array);
    assert.deepEqual(a[i].drawRange, original[i].drawRange);
    for (const name of ["normal", "position"]) {
      assert.deepEqual(
        a[i].attributes[name].array,
        original[i].attributes[name].array,
      );
      a[i].morphAttributes[name].forEach((v, j) =>
        assert.deepEqual(v.array, original[i].morphAttributes[name][j].array),
      );
    }
  }
});

test("法線の読込が止まっても歩行・影・接触光の補正は利用できる", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let aborted = false;
  t.mock.method(globalThis, "fetch", async (file, options) => {
    if (!file.endsWith("walker-skin.bin"))
      return new Response(asset(file.split("/").at(-1)));
    return new Promise((_, reject) =>
      options.signal.addEventListener("abort", () => {
        aborted = true;
        reject(options.signal.reason);
      }),
    );
  });
  const { loadActors } = await import("../drive/pedestrians.ts?timeout-detail");
  const data = await loadActors();
  assert.equal((await data.lighting).length, 4);
  assert.equal(data.shadows.length, 4);
  assert.ok(!aborted);
  t.mock.timers.tick(8000);
  assert.deepEqual(await data.detail, []);
  assert.ok(aborted);
  assert.equal(await loadActors(), data);
});
