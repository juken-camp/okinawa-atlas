import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Matrix4, PerspectiveCamera, Vector3 } from "three";
import { walkerRays } from "../../scripts/roads/walker-rays.mjs";
import * as people from "../../drive/pedestrians.ts";

test("歩行者の体と影用インデックスの有無、別の頂点構成は拒む", () => {
  const body = gunzipSync(readFileSync("public/kokusai/walkers.bin"));
  const nodes = body.readUInt32LE(0),
    faces = body.readUInt32LE(4);
  const transform = new Matrix4().makeScale(1 / 69, 1 / 69, 1 / 69);
  const pose = {
    nodes,
    faces,
    transform: transform.toArray(),
    blend: [1, ...Array(11).fill(0)],
  };
  const camera = new PerspectiveCamera(83, 1, 0.0001, 100);
  camera.position.set(0, 1 / 69, 3 / 69);
  camera.updateMatrixWorld();
  const row = {
    camera: camera.position.toArray(),
    buffer: [300, 300],
    shapes: [pose],
  };
  const hit = () => walkerRays(row, camera)(0, -3 / 69, 1);
  assert.ok(hit());
  if (people.readCasts) {
    const bytes = readFileSync("public/kokusai/walker-shadows.bin");
    pose.faces += people.readCasts(Uint8Array.from(bytes).buffer)[0][1];
    assert.ok(hit());
  }
  pose.faces += 3;
  assert.throws(hit, /index stream/);
});
