import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { routeStyle, trafficFlow, vehiclePose } from "../drive/flow.ts";
import { ONE_WAY, UNPAVED } from "../drive/street-profile.ts";
import {
  bearings,
  steadyCamera,
  smoothReturn,
  wrap,
} from "../drive/journey-camera.ts";
import { spatial, nearestPassing } from "../drive/ambience.ts";
import { readFileSync } from "node:fs";

const near = (a, b, d = 1e-5) => assert.ok(Math.abs(a - b) < d, `${a} ≠ ${b}`);
const lane = {
  length: 200,
  at: (t) => new T.Vector3(0, 0, (-t * 200) / 69),
  widthAt: () => 6,
  tagsAt: () => 0,
  deck: (t) => (t * 20) / 69,
};
test("周囲の車は視点の移動量と独立。一時停止・等時刻・逆シークで同じ ID と車輪位置", () => {
  const a = trafficFlow(102, 41, true),
    b = trafficFlow(104, 41, true);
  assert.ok(a.some((t) => t.direction === 1));
  assert.ok(a.some((t) => t.direction === -1));
  assert.deepEqual(
    trafficFlow(102, 41, false),
    a.filter((t) => t.direction === -1),
  );
  for (const vehicle of a) {
    const same = b.find((t) => t.id === vehicle.id);
    if (same) assert.deepEqual(vehicle, same);
    const next = trafficFlow(102, 41.02, true).find((t) => t.id === vehicle.id);
    if (next) {
      near(
        (next.station - vehicle.station) / 0.02,
        vehicle.direction * vehicle.speed,
        0.004,
      );
      near((next.distance - vehicle.distance) / 0.02, vehicle.speed, 0.004);
    }
  }
  for (const t of [0, 1, 80, 4500, 12000]) {
    const r = trafficFlow(t * 3, t, true);
    assert.ok(r.length > 2 && r.length < 12);
    assert.equal(new Set(r.map((k) => k.id)).size, r.length);
    assert.ok(r.every((k) => k.index >= 0 && k.speed > 4 && k.speed < 9));
  }
  assert.deepEqual(a, trafficFlow(102, 41, true));
  const style = routeStyle(lane.at(0.7));
  assert.notEqual(style, routeStyle(lane.at(0)));
  assert.notDeepEqual(a, trafficFlow(102, 41, true, style));
  assert.deepEqual(
    trafficFlow(102, 41, true, style),
    trafficFlow(102, 41, true, routeStyle(lane.at(0.7))),
  );
});
test("車体の重心・前後輪・坂道でのピッチを左側通行の両方向で確認", () => {
  const up = vehiclePose(lane, 90, 1, 2.54),
    down = vehiclePose(lane, 90, -1, 2.54);
  assert.ok(up.x < 0 && down.x > 0);
  near(up.z * 69, -90);
  near(down.z, up.z);
  near(up.x, -down.x);
  near(up.pitch, Math.atan(0.1));
  near(up.pitch, -down.pitch);
  near(up.steering, 0);
  near(down.steering, 0);
  near(up.y, 9 / 69 + 0.00016);
  for (const { pitch, yaw, x } of [up, down]) {
    const front = new T.Vector3(0, 0, -1).applyEuler(
      new T.Euler(pitch, yaw, 0, "YXZ"),
    );
    near(front.y / -front.z, 0.1);
    assert.equal(Math.sign(front.z), Math.sign(x));
  }
});
test("曲線の内外で舵が変化。狭路・一方通行・未舗装・路端に対向車を置かない", () => {
  const curve = {
    ...lane,
    at: (t) =>
      new T.Vector3(Math.cos(t * 5), 0, -Math.sin(t * 5)).multiplyScalar(
        40 / 69,
      ),
  };
  const forward = vehiclePose(curve, 67, 1, 2.7),
    backward = vehiclePose(curve, 67, -1, 2.7);
  assert.ok(forward.steering > 0.02);
  near(forward.steering, -backward.steering);
  for (const patch of [
    { tagsAt: () => ONE_WAY },
    { tagsAt: () => UNPAVED },
    { widthAt: () => 4.2 },
    { tagsAt: () => 32 },
    { widthAt: (m) => (m > 51 ? 2 : 6) },
    { deck: (t) => (t > 0.25 ? 2 : 1) },
  ]) {
    assert.equal(vehiclePose({ ...lane, ...patch }, 50, -1, 2.5), undefined);
  }
  assert.equal(vehiclePose(lane, 2, -1, 2.5), undefined);
  assert.equal(vehiclePose(lane, 198, -1, 2.5), undefined);
});
test("視線を曲がり角の先へ向けても、歩道位置を決める向きは進行地点に固定", () => {
  const path = {
    length: 100,
    at: (t) => new T.Vector3(Math.max(0, t - 0.5), 0, -Math.min(0.5, t)),
  };
  const view = bearings(path, 0.46, true, 40, 0);
  near(view.lane.z, -1);
  near(view.lane.x, 0);
  assert.ok(view.yaw < 0 && view.turn < 0);
  for (const t of [0, 0.00001, 0.5, 0.99, 1]) {
    for (const z of [0, 0.35, 1]) {
      const v = bearings(path, t, false, 4.8, z);
      assert.ok(Number.isFinite(v.yaw) && Number.isFinite(v.turn));
      near(v.lane.length(), 1);
    }
  }
});
test("カメラは北をまたいでも短い向きに回る。静止・大きなシーク・動きを減らす設定", () => {
  const c = steadyCamera(),
    north = Math.PI - 0.04;
  c.advance(north, 0.01, 4, 0, false);
  const next = c.advance(-north, -0.05, 4.6, 15, false);
  assert.ok(Math.abs(wrap(next.heading - north)) < 0.08);
  assert.deepEqual(c.advance(-north, -0.05, 4.6, 100, false), next);
  assert.equal(c.advance(0.2, 0, 58, 15, false).heading, 0.2);
  assert.equal(c.advance(0.6, 0, 59, 5, true).heading, 0.6);
  c.reset();
  assert.equal(c.advance(-1, 0, 59, 5, false).heading, -1);
  const pan = smoothReturn();
  pan.start(2 * Math.PI + 0.71, -0.43, false);
  let prev = 0.71 + 1e-6;
  for (let i = 0; i < 50; i++) {
    const { yaw, tilt } = pan.step(16);
    assert.ok(yaw >= 0 && yaw <= prev && tilt <= 0);
    prev = yaw;
  }
  assert.ok(!pan.active);
  near(prev, 0);
  pan.start(0.9, 0.7, true);
  assert.equal(pan.active, false);
  near(pan.step(1).yaw, 0);
});
test("環境音の左右は画面と連動。接近中の車が遠ければ通過音を鳴らさない", () => {
  const listener = { x: 20, z: -5 };
  const right = { x: 25, z: -5, id: 0, speed: 6 };
  const front = { x: 20, z: -13, id: 1, speed: 7 };
  assert.ok(spatial(right, listener, 0).pan > 0.82);
  assert.ok(spatial(right, listener, Math.PI).pan < -0.82);
  assert.ok(
    spatial(front, listener, 0).facing >
      spatial(front, listener, Math.PI).facing,
  );
  near(spatial(listener, listener, 0).pan, 0);
  assert.equal(nearestPassing([front, right], listener, 0).id, 0);
  assert.equal(nearestPassing([{ ...front, z: -60 }], listener, 0), undefined);
});
test("配信用３車種の車軸・窓・灯火と短距離用の小型車の容量", () => {
  for (const file of ["hatch", "taxi", "kei"]) {
    const data = readFileSync("public/street/" + file + ".glb");
    if (file === "hatch") assert.ok(data.length <= 190000);
    const gltf = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)));
    for (const name of ["Paint", "Smoked glass", "Headlight", "Tail"])
      assert.ok(gltf.materials.some((m) => m.name === name));
    for (const pivot of ["AxleFront", "AxleRear"]) {
      const axle = gltf.nodes.find((k) => k.name === pivot);
      assert.ok(axle && axle.translation[1] > 0.24);
      assert.equal(
        Math.sign(axle.translation[2]),
        pivot === "AxleFront" ? -1 : 1,
      );
      const primitives =
        gltf.meshes[gltf.nodes[axle.children[0]].mesh].primitives;
      assert.ok(
        primitives.some((p) => gltf.materials[p.material].name === "Tyre"),
      );
    }
  }
});
