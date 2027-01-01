import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { setTimeout as delay } from "node:timers/promises";
import * as T from "three";
import { assetsPending } from "../../drive/drive-assets.ts";
import { lakeAt, lakeField, reservoir } from "../../drive/roads/reservoir.ts";
import { channelColour } from "../../drive/roads/shore-paint.ts";
import { roadRelief } from "../../drive/roads/land-depth.ts";
import { streetGrid, recut } from "../../drive/verge.ts";
import { approachRoutes } from "../../scripts/roads/approach-routes.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { surfaceAt } from "../../scripts/roads/contact.mjs";

const name = "roads/l1/3504-1733.bin";
const bytes = readFileSync("public/" + name);
const way = 164171568;
const ox = 10700 / 128,
  oz = -34997 / 128;
const n = Math.hypot(325, 214);
const dx = -325 / n,
  dz = -214 / n;
const at = (t) =>
  new T.Vector3(ox + (t * dx * n) / 128, 0, oz + (t * dz * n) / 128);
function checkGrid(g) {
  const { position: p, normal, uv } = g.attributes;
  assert.equal(p.count, normal.count);
  assert.equal(p.count, uv.count);
  for (const a of [p, normal, uv]) assert.ok(a.array.every(Number.isFinite));
  const index = g.index;
  let minArea = Infinity;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i),
      b = index.getX(i + 1),
      c = index.getX(i + 2);
    minArea = Math.min(
      minArea,
      (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) -
        (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a)),
    );
  }
  assert.ok(minArea > 0, String(minArea));
}
test("貯水池の両方の保護資料を検査してから利用する", async () => {
  const packet = JSON.parse(gunzipSync(bytes));
  const field = await lakeField(packet);
  assert.equal(field.length, 176 * 176);
  assert.ok(field.some((v) => v > 60));
  for (const [i, x] of [
    [0, 2],
    [1, way + 1],
    [2, 8],
    [3, 572],
    [4, 791],
    [5, 175],
    [6, ""],
    [7, null],
    [6, packet[6].replace(/^./, "Q")],
    [7, packet[7].replace(/^./, "Q")],
  ]) {
    assert.equal(await lakeField(packet.with(i, x)), undefined);
  }
  assert.equal(await lakeField(), undefined);
  assert.equal(await lakeField(packet.slice(0, 7)), undefined);
});

test("遅い湖面は初画面を待たせず、同じ地形を一度だけ再作成し、島と岸を保存する", async (t) => {
  const reply = Promise.withResolvers();
  let hits = 0;
  t.mock.method(globalThis, "fetch", (url) => {
    assert.equal(url, "./" + name);
    hits++;
    return reply.promise;
  });
  const scene = new T.Scene();
  const layer = roadRelief(scene);
  const geo = new T.BufferGeometry();
  const deck = (geo.userData.deck = () => 103 / 69);
  layer.use(deck);
  const changed = Promise.withResolvers();
  const lake = reservoir((d) => {
    assert.equal(deck, d);
    recut(d);
    changed.resolve();
  });
  const tile = new T.Mesh(
    new T.PlaneGeometry(128, 128),
    new T.MeshStandardMaterial({ transparent: true }),
  );
  tile.position.set(0, 0, -384);
  tile.renderOrder = -3;
  scene.add(tile);
  const original = (tile.geometry = streetGrid(
    0,
    -384,
    82,
    -274,
    () => 94 / 69,
    { at, t: 0.4, deck, length: 209 },
  ));
  let disposed = 0;
  original.addEventListener("dispose", () => disposed++);
  lake.update(geo, way + 1);
  assert.equal(hits, 0);
  lake.update(geo, way);
  lake.update(geo, way);
  assert.equal(hits, 1);
  assert.ok(assetsPending());
  await delay(765);
  assert.ok(!assetsPending());
  assert.equal(tile.geometry, original);
  assert.equal(lakeAt(deck, 0, -384), undefined);
  reply.resolve(new Response(bytes));
  await changed.promise;
  const current = tile.geometry;
  assert.equal(disposed, 1);
  assert.notEqual(current, original);
  assert.equal(lakeAt(deck, 0, -256), undefined);
  assert.ok(lakeAt(deck, 0, -384));
  assert.ok(current.hasAttribute("lakeBank"));
  const read = surfaceAt(current, ox, oz, 0, -384, 400);
  assert.ok(Math.abs(read(dx * 82, dz * 82) - 65) < 0.001);
  assert.ok(Math.abs(read(-dx * 125, -dz * 125) - 94) < 0.001);
  checkGrid(current);
  const before = current.attributes.position.array.slice();
  for (let i = 0; i < 4; i++) recut(deck);
  assert.equal(tile.geometry, current);
  assert.deepEqual(current.attributes.position.array, before);
  geo.dispose();
  assert.equal(lakeAt(deck, 0, -384), undefined);
  lake.dispose();
  layer.dispose();
  current.dispose();
  tile.material.dispose();
});

test("経路を破棄した後の湖面は別の旅に適用しない", async (t) => {
  const reply = Promise.withResolvers();
  let calls = 0,
    signal;
  t.mock.method(globalThis, "fetch", (_, options) => {
    signal = options.signal;
    return reply.promise;
  });
  const geo = new T.BufferGeometry();
  const deck = (geo.userData.deck = () => 1);
  const lake = reservoir(() => calls++);
  lake.update(geo, way);
  geo.dispose();
  assert.ok(signal.aborted);
  reply.resolve(new Response(bytes));
  await delay(30);
  assert.equal(calls, 0);
  assert.equal(lakeAt(deck, 0, -384), undefined);
  lake.dispose();
});

test("実際の橋の往復シークでも一回だけ要求し、資料が欠けた時は従来の地形を使う", async () => {
  const course = approachRoutes().find((c) => c.id === "approach-takuji");
  for (const offline of [[], ["roads/l1/"]])
    await inspectCourse(
      { ...course, metres: 83 },
      async ({ g, at, height, length, update, requests }) => {
        for (const m of [83, 609, 0, 83]) {
          const t = m / length;
          await update(t);
          const p = at(t);
          const grid = streetGrid(
            0,
            -384,
            2 * Math.round(p.x / 2),
            2 * Math.round(p.z / 2),
            height,
            { at, t, deck: g.userData.deck, length },
          );
          assert.equal(grid.hasAttribute("lakeBank"), !offline.length);
          checkGrid(grid);
          grid.dispose();
        }
        assert.equal(requests.filter((path) => path === name).length, 1);
      },
      { offline },
    );
});

test("湖面の色を橋下の地形だけに使い、異なる地表のシェーダを変更しない", () => {
  const g = new T.PlaneGeometry();
  g.setAttribute(
    "lakeBank",
    new T.Uint8BufferAttribute(new Uint8Array(12), 3, true),
  );
  const mat = new T.MeshStandardMaterial({ map: new T.CanvasTexture({}) });
  const before = mat.onBeforeCompile,
    key = mat.customProgramCacheKey();
  const stop = channelColour(g, mat);
  assert.notEqual(mat.customProgramCacheKey(), key);
  const shader = {
    vertexShader: "#include <begin_vertex>\nground=position.xz*69.;",
    fragmentShader:
      "vec3 street=vec3(1.);vec3 earth=street;vec3 lawn=earth;float variation=1.;water=mix(water,seaSide,tideCoverage);water*=1.-boundary;diffuseColor.rgb=mix(colour,waterColour,water);",
  };
  for (const part of [
    "ground=position.xz",
    "vec3 earth=",
    "vec3 lawn=",
    "vec3 street=",
    "float variation=",
    "water*=1.-boundary;",
    "diffuseColor.rgb=",
  ]) {
    const partial = Object.fromEntries(
      Object.entries(shader).map(([k, v]) => [k, v.replace(part, "")]),
    );
    const saved = { ...partial };
    mat.onBeforeCompile(partial);
    assert.deepEqual(partial, saved);
  }
  const modern = {
    ...shader,
    fragmentShader: "vec2 seaSlope=vec2(0.);" + shader.fragmentShader,
  };
  mat.onBeforeCompile(modern);
  mat.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /lakeBank/);
  assert.match(shader.fragmentShader, /damStone/);
  assert.notEqual(shader.fragmentShader, modern.fragmentShader);
  assert.match(modern.fragmentShader, /waterShade/);
  stop();
  assert.equal(mat.customProgramCacheKey(), key);
  assert.equal(mat.onBeforeCompile, before);
  g.dispose();
  mat.map.dispose();
  mat.dispose();
});
