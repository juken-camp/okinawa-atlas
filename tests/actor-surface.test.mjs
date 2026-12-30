import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as T from "three";
import { pedestrians, readCasts } from "../drive/pedestrians.ts";
import { actorSurface, readActorShade } from "../drive/actor-surface.ts";

const asset = (name) =>
  Uint8Array.from(readFileSync("public/kokusai/" + name)).buffer;
const packed = asset("walker-occlusion.bin");
const source = asset("walkers.bin");
const body = Uint8Array.from(gunzipSync(new Uint8Array(source))).buffer;
const shade = readActorShade(body, packed);
const shadows = readCasts(asset("walker-shadows.bin"));

test("4体の接触影は小容量で、頂点順の違う素材や破損時は無効", () => {
  assert.ok(packed.byteLength <= 11000);
  assert.equal(shade.length, 4);
  const bytes = new DataView(body);
  let start = 0;
  for (const levels of shade) {
    const n = bytes.getUint32(start, true);
    assert.equal(levels.length, n);
    assert.ok(levels.every((v) => v <= 15));
    assert.ok(levels.some((v) => v >= 8) && levels.some((v) => v === 0));
    start += 8 + n * 12 + 2 * bytes.getUint32(start + 4, true);
  }
  assert.equal(start, body.byteLength);
  const corrupt = packed.slice(0);
  new Uint8Array(corrupt)[77] ^= 1;
  const stale = body.slice(0);
  new Uint8Array(stale)[12] ^= 1;
  for (const bad of [
    undefined,
    packed.slice(0, 5),
    packed.slice(0, -1),
    new ArrayBuffer(16385),
    corrupt,
  ])
    assert.deepEqual(readActorShade(body, bad), []);
  assert.deepEqual(readActorShade(stale, packed), []);
});

test("衣服の粗さを保ち、肌・髪・靴は別の仕上げを使う", () => {
  const tags = Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 250]);
  const values = actorSurface(tags, new Uint8Array(tags.length).fill(15));
  assert.equal(values.length, 2 * tags.length);
  assert.equal(values[3], 255);
  assert.equal(values[15], 255);
  assert.ok(values[5] < values[1] && values[1] < values[7]);
  for (let k = 0; k < tags.length; k++) assert.ok(values[2 * k] <= 150);
  const plain = actorSurface(tags);
  assert.deepEqual(plain, actorSurface(tags, Uint8Array.of(1)));
  for (let k = 0; k < tags.length; k++) {
    assert.equal(plain[2 * k], 0);
    assert.equal(plain[2 * k + 1], values[2 * k + 1]);
  }
});

test("陰影を加えても服・歩行12相・投影用の頂点と面は共通", () => {
  const build = (shade) => {
    const group = new T.Group();
    pedestrians(
      group,
      () => 0,
      () => 0,
      () => false,
      new T.MeshBasicMaterial(),
      { body, shadows, shade },
      Array.from({ length: 4 }, () => new T.Texture()),
    );
    return group.children;
  };
  const base = build(),
    actors = build(shade);
  assert.equal(actors.length, 5);
  for (let i = 0; i < 4; i++) {
    const a = actors[i].geometry,
      b = base[i].geometry;
    const finish = a.attributes.finish;
    assert.equal(finish.normalized, true);
    assert.equal(finish.itemSize, 2);
    assert.equal(finish.count, a.attributes.position.count);
    assert.ok(finish.array instanceof Uint8Array);
    assert.deepEqual(a.index.array, b.index.array);
    assert.deepEqual(a.drawRange, b.drawRange);
    assert.ok(a.drawRange.count < a.index.count);
    for (const name of ["position", "normal", "uv", "garment"])
      assert.deepEqual(a.attributes[name].array, b.attributes[name].array);
    for (const name of ["position", "normal"]) {
      assert.equal(a.morphAttributes[name].length, 12);
      a.morphAttributes[name].forEach((frame, k) =>
        assert.deepEqual(frame.array, b.morphAttributes[name][k].array),
      );
    }
    for (let k = 0; k < finish.count; k++) {
      assert.equal(finish.array[2 * k], 10 * shade[i][k]);
      if (a.attributes.garment.array[k] !== 0)
        assert.equal(finish.array[2 * k + 1], 255);
    }
  }
});

test("接触影の通信が止まっても人物と元の投影は残る", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let aborted = false;
  t.mock.method(globalThis, "fetch", async (path, { signal } = {}) => {
    if (path.endsWith("walker-occlusion.bin"))
      return new Promise((_, reject) => {
        signal.addEventListener("abort", () => {
          aborted = true;
          reject(signal.reason);
        });
      });
    if (path.endsWith("walker-shadows.bin"))
      return new Response(asset("walker-shadows.bin"));
    return new Response(source);
  });
  const { loadActors } = await import("../drive/pedestrians.ts?fallback");
  const result = await loadActors();
  assert.ok(!aborted);
  t.mock.timers.tick(8000);
  await result.lighting;
  assert.ok(aborted);
  assert.deepEqual(result.body, body);
  assert.equal(result.shadows.length, 4);
  assert.deepEqual(result.shade, []);
  assert.equal(await loadActors(), result);
});

test("低速時に歩行を妨げず、遅れた接触影は使用中の人物だけに一度反映する", async (t) => {
  let release;
  const pending = new Promise((ok) => (release = ok));
  t.mock.method(globalThis, "fetch", async (path) => {
    if (path.endsWith("walker-occlusion.bin")) return pending;
    return new Response(
      path.endsWith("walker-shadows.bin")
        ? asset("walker-shadows.bin")
        : source,
    );
  });
  const { loadActors } = await import("../drive/pedestrians.ts?late");
  const data = await loadActors();
  let live = 0,
    stale = 0;
  const add = (update) => {
    const group = new T.Group();
    pedestrians(
      group,
      () => 0,
      () => 0,
      () => false,
      new T.MeshBasicMaterial(),
      data,
      Array.from({ length: 4 }, () => new T.Texture()),
      undefined,
      update,
    );
    return group.children.slice(0, 4).map((obj) => obj.geometry);
  };
  const shown = add(() => live++);
  const gone = add(() => stale++);
  const bytes = shown.map((g) => g.attributes.finish.array.slice());
  for (let g of gone) g.dispose();
  release(new Response(packed));
  await data.lighting;
  assert.equal(live, 1);
  assert.equal(stale, 0);
  const later = add(() => live++);
  for (let i = 0; i < 4; i++) {
    const finish = shown[i].attributes.finish;
    assert.equal(finish.version, 1);
    assert.notDeepEqual(finish.array, bytes[i]);
    assert.deepEqual(gone[i].attributes.finish.array, bytes[i]);
    assert.deepEqual(later[i].attributes.finish.array, finish.array);
    for (let j = 1; j < finish.array.length; j += 2)
      assert.equal(finish.array[j], bytes[i][j]);
  }
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(live, 1);
});
