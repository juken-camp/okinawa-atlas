// Optional post-processing of WALKERS=1. Use the installed scene's mesh
// builder, pose weights and instance transforms. No replacement actors in
// the player. A triangle is a potential occluder; cutout alpha, footwear
// contact planes and cast shadows are deliberately not modelled here.
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import {
  Box3,
  Group,
  Mesh,
  MeshBasicMaterial,
  Raycaster,
  Texture,
  Vector3,
} from "three";
import assert from "node:assert/strict";
import * as people from "../../drive/pedestrians.ts";

let models;
function bodies() {
  if (models) return models;
  const group = new Group(),
    data = gunzipSync(readFileSync("public/kokusai/walkers.bin"));
  const maps = Array.from({ length: 4 }, () => new Texture());
  // The newer actor builder appends a shorter index stream for shadows.
  // The regular draw range still ends at the original body triangles.
  const body = Uint8Array.from(data).buffer;
  const shadowFile = "public/kokusai/walker-shadows.bin";
  const shadows = people.readCasts && existsSync(shadowFile)
    ? people.readCasts(Uint8Array.from(readFileSync(shadowFile)).buffer)
    : [];
  people.pedestrians(
    group,
    () => 0,
    () => 0,
    () => false,
    new MeshBasicMaterial(),
    people.readCasts ? { body, shadows } : body,
    maps,
  );
  const sources = group.children.filter(
    (o) => o.geometry.morphAttributes.position?.length,
  );
  assert.equal(sources.length, maps.length);
  const shapes = new Map(
    sources.map((o) => [o.geometry.attributes.position.count, o]),
  );
  assert.equal(shapes.size, maps.length);
  return (models = shapes);
}

export function walkerRays(row, camera) {
  const src = bodies();
  assert.ok(Array.isArray(row.shapes), "Recapture with WALKERS=1");
  const origin = new Vector3().fromArray(row.camera);
  const ray = new Raycaster(origin, new Vector3());
  const vertex = new Vector3();
  const actors = [];
  const feet = [];
  const [w, h] = row.buffer;
  for (const pose of row.shapes) {
    const base = src.get(pose.nodes);
    assert.ok(base, "Unknown mesh, check the captured build");
    // An optional shadow file may have failed during capture.
    assert.ok(
      pose.faces === base.geometry.index.count ||
        pose.faces === base.geometry.drawRange.count,
      "Unknown index stream, check the captured build",
    );
    const actor = new Mesh(base.geometry, base.material);
    actor.matrixAutoUpdate = false;
    actor.matrixWorld.fromArray(pose.transform);
    assert.equal(pose.blend.length, actor.morphTargetInfluences.length);
    actor.morphTargetInfluences = pose.blend;
    const box = new Box3();
    for (let j = 0; j < pose.nodes; j++)
      box.expandByPoint(actor.getVertexPosition(j, vertex));
    actors.push([actor, box.applyMatrix4(actor.matrixWorld)]);
    const foot = vertex
      .setFromMatrixPosition(actor.matrixWorld)
      .project(camera);
    if (foot.z > -1 && foot.z < 1)
      feet.push([(foot.x + 1) * w * 0.5 - 0.5, (1 - foot.y) * h * 0.5 - 0.5]);
  }
  const hits = [];
  const test = (x, z, y) => {
    const dir = ray.ray.direction;
    dir.set(x, y / 69, z).sub(origin);
    ray.far = dir.length();
    dir.normalize();
    for (const [mesh, box] of actors) {
      if (!ray.ray.intersectsBox(box)) continue;
      hits.length = 0;
      mesh.raycast(ray, hits);
      if (hits.length) return true;
    }
    return false;
  };
  // Also record the four pixel centres used in the bilinear reading,
  // and distance to the closest projected actor origin (near the feet).
  // Neither diagnostic removes an event from the original total.
  test.edge = (x, z, y, [a, b]) => {
    const depth = vertex.set(x, y / 69, z).project(camera).z;
    const dist = Math.min(...feet.map(([u, v]) => Math.hypot(u - a, v - b)));
    let touches = 0;
    for (const i of [Math.floor(a), Math.ceil(a)])
      for (const j of [Math.floor(b), Math.ceil(b)]) {
        vertex
          .set((2 * (i + 0.5)) / w - 1, 1 - (2 * (j + 0.5)) / h, depth)
          .unproject(camera);
        if (test(vertex.x, vertex.z, 69 * vertex.y)) touches++;
      }
    return [touches, Number.isFinite(dist) ? +dist.toFixed(2) : null];
  };
  return test;
}
