import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { installSpace } from "../../scripts/roads/space.mjs";

test("遠景の破棄領域に全断面が収まる時だけ注記し、元の干渉候補を残す", () => {
  const target = {};
  installSpace(target);
  const camera = new T.PerspectiveCamera();
  camera.userData.road = {
    at: (t) => new T.Vector3(0, 0, t / 69),
    length: 1,
    t: 0.5,
    deck: () => 0,
  };
  const main = new T.Mesh(new T.PlaneGeometry());
  main.geometry.setAttribute(
    "offsetM",
    new T.Float32BufferAttribute([0, 0, 0, 0], 1),
  );
  main.geometry.userData.walk = true;
  const g = new T.PlaneGeometry(1, 1);
  g.setAttribute("floorHeight", new T.BufferAttribute(new Float32Array(4), 1));
  g.setAttribute("biome", new T.BufferAttribute(new Float32Array(12), 3));
  const mat = new T.ShaderMaterial({
    vertexShader: "vec3 q=position-cameraPosition; relative=q;",
    fragmentShader: "float d=length(relative.xz); if(d<3.55)discard;",
  });
  const mesh = new T.Mesh(g, mat);
  const scene = new T.Scene();
  scene.add(mesh);
  function sample(expected) {
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    const result = target.inspectRoadSpace(scene, main, camera);
    assert.equal(result.contacts, 1);
    assert.deepEqual(result.groups[0].body, [0]);
    assert.equal(!!result.groups[0].discardedByShader, expected);
  }
  sample(true);
  camera.position.x = 3.54;
  sample(false);
  camera.position.x = 0;
  mesh.position.x = 0.1;
  sample(false);
  mesh.position.x = 0;
  mat.fragmentShader = "float d=length(relative.xz);";
  sample(false);
});

test("曲がり角の歩行位置を、基点の先読みと本体の前後1.56 mで別々に判定する", () => {
  const target = {};
  installSpace(target);
  const main = new T.Mesh(new T.PlaneGeometry());
  main.geometry.setAttribute(
    "offsetM",
    new T.Float32BufferAttribute([4, 4, 4, 4], 1),
  );
  main.geometry.userData.walk = true;
  main.geometry.userData.look = (0.095 * 69) / 30;
  const at = (t) =>
    new T.Vector3(
      (Math.max(0, t - 0.5) * 30) / 69,
      0,
      (Math.min(0, t - 0.5) * 30) / 69,
    );
  const cam = new T.PerspectiveCamera();
  cam.userData.road = { at, length: 30, t: 0.5, deck: () => 0 };
  const mesh = new T.Mesh(
    new T.BoxGeometry(0.2 / 69, 2 / 69, 0.2 / 69),
    new T.MeshBasicMaterial(),
  );
  const scene = new T.Scene();
  scene.add(mesh);
  mesh.position.set(4 / Math.SQRT2 / 69, 1 / 69, -4 / Math.SQRT2 / 69);
  scene.updateMatrixWorld();
  const run = () => target.inspectRoadSpace(scene, main, cam, [30, 30]);
  assert.equal(run().contacts, 0);
  target.roadSpaceLane = true;
  const result = run();
  assert.equal(result.contacts, 1);
  assert.equal(result.laneReach, 1.56);
  assert.equal(result.reversals, 0);
  cam.userData.road.at = (t) =>
    new T.Vector3(Math.round(Math.abs(t * 30 - 15) * 1000) / 69000, 0, 0);
  assert.equal(run().reversals, 1);
});
