import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Vector3, Matrix4 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { modelParts } from "../drive/model-parts.ts";
import { lensPosition } from "../drive/emitters.ts";
import {
  decodeLights,
  encodeAim,
  lampPage,
  lightPose,
  nearbyLights,
  nearestLightFace,
} from "../drive/lamp-bearing.ts";
import { plantingClearance } from "../drive/tree-lines.ts";

const load = (name) => readFileSync(new URL("../" + name, import.meta.url));
const table = JSON.parse(load("drive/lamp-facing.json"));
const page = (key) =>
  JSON.parse(gunzipSync(load("public/wayside/" + key + ".bin")));

test("沖縄県内の街灯の実点にだけ推定方位を対応。並び替えや座標変更では流用しない", () => {
  let count = 0,
    attached = 0;
  const sizes = [0, 0, 0, 0];
  for (const key of JSON.parse(load("drive/wayside.json"))) {
    const rows = page(key);
    const lamps = rows.filter((p) => p[0] === "light");
    count += lamps.length;
    if (!lamps.length) {
      assert.equal(table[key], undefined);
      continue;
    }
    const rec = table[key];
    attached++;
    assert.equal(lampPage(lamps), rec[0]);
    const result = decodeLights(rows, rec);
    for (const entry of lamps) {
      const aim = result.get(entry);
      sizes[aim?.scale ?? 0]++;
      if (aim) assert.ok(aim.yaw >= 0 && aim.yaw < 2 * Math.PI);
    }
    const [check, chars] = rec;
    assert.equal(decodeLights(rows, [check, chars.slice(2)]).size, 0);
    assert.equal(decodeLights(rows, [check, chars.slice(0, -1) + "!"]).size, 0);
    if (lamps.length > 1)
      assert.equal(decodeLights([...lamps].reverse(), rec).size, 0);
    lamps[0][1] += 0.4;
    assert.equal(decodeLights(rows, rec).size, 0);
  }
  assert.equal(count, 2454);
  assert.equal(attached, Object.keys(table).length);
  assert.deepEqual(sizes, [156, 669, 772, 857]);
});

test("全周1024段階の量子化。向かい合う灯具は同じ基準線を照らし、経路を替えても支持点は動かない", async () => {
  const raw = load("public/street/road-lamp.glb");
  const glb = await new GLTFLoader().parseAsync(
    raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length),
    "",
  );
  const part = modelParts(glb.scene).find(
    (p) => p.mesh.material.name === "LED panel",
  );
  const lens = lensPosition(part.mesh.geometry, part.base, "street");
  assert.ok(lens.x > 0);
  const row = ["light", -25771.1, 23021.8];
  for (let n = 0; n < 360; n += 3)
    for (const w of [1.9, 5.7, 9]) {
      const t = (n * Math.PI) / 180,
        dx = Math.cos(t),
        dz = Math.sin(t);
      const along = (m) => [dx * m, dz * m];
      const a = along(-17),
        b = along(17);
      for (const side of [-1, 1]) {
        const d = side * (w * 0.5 + 1),
          x = -dz * d,
          z = dx * d;
        const fit = nearestLightFace(x, z, [[w, ...a, ...b]]);
        const reverse = nearestLightFace(x, z, [[w, ...b, ...a]]);
        assert.equal(encodeAim(fit), encodeAim(reverse));
        const fixed = decodeLights(
          [row],
          [lampPage([row]), encodeAim(fit)],
        ).get(row);
        const p = { x: 0, z: 0, w, d: Math.abs(d), dx, dz };
        const q = lightPose(fixed, x, z, p);
        assert.deepEqual(
          q,
          lightPose(fixed, x, z, { ...p, dx: -dz, dz: dx, d: 87 }),
        );
        const light = lens
          .clone()
          .applyMatrix4(new Matrix4().makeRotationY(q.yaw))
          .multiplyScalar(q.height);
        const normal = new Vector3(-x, 0, -z).normalize();
        assert.ok(light.dot(normal) > 0.25);
        const tangent = Math.abs(dx * light.x + dz * light.z);
        assert.ok(tangent < 0.012, "light should not aim along the street");
        assert.ok(Math.hypot(light.x + x, light.z + z) < Math.abs(d));
      }
    }
});

test("近い街灯を優先し、遠い線、延長線上、車道上、橋の下、カメラの横切りを除く", () => {
  const rows = [
    ["light", 161, 0],
    ["light", 31, 0],
    ["tree", 1, 0],
    ["light", 2, 0],
    ["light", -2, 0],
  ];
  const sorted = (xs) => nearbyLights(xs, 0, 0).map((item) => item.x);
  assert.deepEqual(sorted(rows), [-2, 2, 31]);
  assert.deepEqual(sorted(rows.reverse()), [-2, 2, 31]);
  for (const way of [
    [6, 0, 19, 9, 19],
    [1, 3, 1.8, 7, 1.8],
    [1, 0, 0, 0, 0],
    [6, -3, 1, 3, 1],
  ])
    assert.equal(nearestLightFace(0, 0, [way]), undefined);
  const p = { x: 0, z: 0, dx: 1, dz: 0, w: 5, d: 3.4 };
  assert.equal(lightPose(undefined, 0, 3.4, { ...p, under: 1 }), undefined);
  assert.equal(lightPose(undefined, 0, 2.64, { ...p, d: 2.64 }), undefined);
  assert.equal(lightPose(undefined, 0, 23, { ...p, d: 23 }), undefined);
  assert.equal(encodeAim(), "AA");
  const safe = plantingClearance(
    [-10, 10].map((x) => ({ x, z: 0, w: 5, eyeX: x, eyeZ: 3.42 })),
  );
  assert.equal(safe(0, 3.4, 0.2, 0.83), false);
  assert.equal(safe(0, 4.5, 0.2, 0.83), true);
});
