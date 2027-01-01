import assert from "node:assert/strict";
import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { lampWalls } from "../../drive/roads/lamp-walls.ts";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { lampGaps } from "../../scripts/roads/lamp-gaps.mjs";
import { lightPage } from "../../scripts/roads/lights.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { lightRoutes } from "../../scripts/roads/light-routes.mjs";
import { plan, coord, courses } from "../../scripts/roads/courses.mjs";
import files from "../../drive/roads/tiles.json" with { type: "json" };
import { readLights } from "../../drive/roads/supplement.ts";

test("街灯の収録点はwaysideの行番号・10cm単位の位置と一致する", () => {
  let total = 0;
  for (const id of files.p1) {
    const raw = JSON.parse(
      gunzipSync(readFileSync("public/roads/p1/" + id + ".bin")),
    );
    assert.deepEqual(raw, lightPage(id));
    const lamps = readLights(id, raw);
    const original = JSON.parse(
      gunzipSync(readFileSync("public/wayside/" + id + ".bin")),
    );
    assert.equal(lamps.length, raw[2].length);
    total += lamps.length;
    for (const [n, p] of lamps.entries()) {
      assert.deepEqual(original[raw[2][n][0]], ["light", ...p]);
      const [a, b, c, d] = files.lightBounds[id],
        [x, z] = id.split("-").map(Number);
      const u = p[0] / 69 - (x - 3504) * 128,
        v = p[1] / 69 - (z - 1736) * 128;
      assert.ok(a <= u && u <= c && b <= v && v <= d);
    }
  }
  assert.equal(total, 2454);
});

test("別の街灯区画、範囲外、順序が崩れた行、応答不明は使用しない", () => {
  const id = files.p1[0],
    other = files.p1[1];
  for (const data of [
    undefined,
    null,
    {},
    [],
    [1, other, [[0, 0, 0]]],
    [0, id, [[0, 0, 0]]],
    [1, id, [[0, 88320, 2]]],
    [
      1,
      id,
      [
        [1, 0, 0],
        [0, 1, 1],
      ],
    ],
    [
      1,
      id,
      [
        [0, 0, 0],
        [0, 1, 2],
      ],
    ],
    [1, id, [[0, 1, NaN]]],
    [1, id, [[0, 2, "3"]]],
    [1, id, [[0, 1, 2], null]],
  ])
    assert.deepEqual(readLights(id, data), []);
});

const lit = lightRoutes(plan, coord);
for (const [id, m, slot, expect] of [
  ["shuri", 1187, null, "raised"],
  ["waylight-3501-1738-0", 1124.05, "3501-1738/726", "raised"],
  ["waylight-3501-1738-0-rev", 765.85, "3501-1738/726", "raised"],
  ["waylight-3500-1738-6-rev", 103.6, "3500-1738/1048", "transition"],
  ["waylight-3500-1738-5", 70.4, "3500-1738/465", "path"],
  ["waylight-3490-1736-0", 50.1, "3490-1736/47", "shared"],
]) {
  test(
    id + " 街灯の位置と歩行位置を独立に再構成して両方向の接線で照合",
    async () => {
      const c = [...lit, ...courses].find((c) => c.id === id);
      await inspectCourse(c, async (ctx) => {
        await ctx.update(m / ctx.length);
        const near = lampGaps(ctx, m - 10, m + 10);
        const p = near.find((q) =>
          slot ? q.id === slot : Math.abs(q.atM - m) < 0.5,
        );
        assert.ok(p, JSON.stringify(near));
        assert.ok(Math.min(p.nearest, p.current) >= 0.52, JSON.stringify(p));
        assert.ok(p.rate <= 0.225, JSON.stringify(p));
        const walls = ctx.g.userData.lampSites;
        assert.ok(
          walls.some(
            (x, i) =>
              i % 2 === 0 &&
              Math.hypot(x * 69 - p.x, walls[i + 1] * 69 - p.z) < 0.001,
          ),
        );
        if (expect === "path") {
          assert.ok(Math.abs(p.off) > 0.1 && Math.abs(p.off) <= 0.3201);
          assert.equal(p.w, 2);
        } else if (expect === "shared") {
          assert.equal(p.w, 5);
          assert.ok(p.off > 2 && p.off < 3);
        } else {
          assert.ok(p.edge > 0.32);
          if (expect === "transition") assert.ok(p.off < 0);
        }
      });
    },
  );
}

test("散策は実物の街灯GLBと地図点を照合し、隠れた親、未補充の13本目と別の柱を除く", async () => {
  const { scene } = await new GLTFLoader().parseAsync(
    Uint8Array.from(readFileSync("public/street/road-lamp.glb")).buffer,
    "",
  );
  scene.updateMatrixWorld(true);
  const height = new T.Box3().setFromObject(scene).getSize(new T.Vector3()).y;
  const root = new T.Scene(),
    group = new T.Group();
  root.add(group);
  group.position.set(-1778, 1, 106);
  const points = Array.from({ length: 13 }, (_, j) => [
    group.position.x + (j * 4) / 69,
    group.position.z - 1 / 69,
  ]);
  const g = new T.BufferGeometry();
  const known = [11, 21, 11, 21];
  g.userData.poleWalls = [...known];
  g.userData.lampSites = points.flat();
  assert.deepEqual(lampWalls(root, g), known);
  scene.traverse((node) => {
    if (!node.isMesh) return;
    const mesh = new T.InstancedMesh(node.geometry, node.material, 12);
    const s = 7.64 / (69 * height);
    for (let j = 0; j < 12; j++) {
      const local = new T.Matrix4()
        .makeRotationY(0.35 * j)
        .scale(new T.Vector3(s, s, s));
      local.setPosition((j * 4) / 69, 0, -1 / 69);
      mesh.setMatrixAt(j, local.multiply(node.matrixWorld));
    }
    group.add(mesh);
  });
  root.updateMatrixWorld();
  assert.deepEqual(lampWalls(root, g), [
    ...known,
    ...points.slice(0, 12).flatMap((p) => [...p, ...p]),
  ]);
  group.visible = false;
  assert.deepEqual(lampWalls(root, g), known);
  group.visible = true;
  for (const o of group.children) o.count = 0;
  assert.deepEqual(lampWalls(root, g), known);
  for (const o of group.children) o.count = 12;
  group.position.z += 0.2 / 69;
  root.updateMatrixWorld();
  assert.deepEqual(lampWalls(root, g), known);
  assert.deepEqual(g.userData.poleWalls, known);
});
