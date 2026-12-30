import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { PerspectiveCamera, Vector3 } from "three";
import { ONE_WAY } from "../../drive/street-profile.ts";
import { trafficRays, verifyFleet } from "../../scripts/roads/traffic-rays.mjs";

const current = existsSync("drive/flow.ts");
const names = current ? ["kei", "taxi", "hatch"] : ["kei", "taxi"];
const files = names.map((name) => {
  const p = "/street/" + name + ".glb";
  return [p, 0, statSync("public" + p).size];
});
test("撮影時の車種構成・データサイズと異なる再生を拒む", () => {
  assert.equal(verifyFleet(files), current ? "clock" : "distance");
  const wrong = current
    ? files.slice(0, 2)
    : [...files, ["/street/hatch.glb", 0, 1]];
  assert.throws(() => verifyFleet(wrong), /different traffic/);
  assert.throws(
    () => verifyFleet([["/street/kei.glb", 0, 1], ...files]),
    /different traffic/,
  );
});

// A straight road far from the scene origin exposes lost instance group
// translations. A target through the car and a target under it differ.
const at = (t) => new Vector3(-5552.3, 0, 3370.1 + (t * 480) / 69);
const viewport = { width: 393, height: 852 };
const flow = current && (await import("../../drive/flow.ts"));
function actors(cursor, seconds, walk) {
  return flow.trafficFlow(cursor, seconds, walk, flow.routeStyle(at(0)));
}
function fixture({ walk = false, width = 6, bits = 64, offset = 3.2 } = {}) {
  const seconds = 12.345,
    direction = walk ? 1 : -1;
  const car =
    current &&
    actors(230, seconds, walk).find(
      (a) => a.direction === direction && a.station > 160 && a.station < 330,
    );
  if (current) assert.ok(car);
  const metres = current ? car.station - 20 : 170;
  const station = current
    ? car.station
    : 312 - metres * 0.72 + Math.sin(132) * 21;
  const samples = Array.from({ length: 321 }, (_, i) => [
    i * 1.5,
    0,
    0,
    0,
    0,
    0,
    0,
    width,
    offset,
    0,
    0,
    bits,
  ]);
  const camera = new PerspectiveCamera(83, 393 / 852, 0.0001, 100);
  camera.position.copy(at(metres / 480));
  camera.position.y = 1.45 / 69;
  camera.rotation.set(0, Math.PI, 0, "YXZ");
  camera.updateMatrixWorld();
  const row = {
    metres,
    camera: camera.position.toArray(),
    euler: [0, Math.PI, 0],
    fov: 83,
    buffer: [250, 542],
  };
  if (current) {
    const cars = [];
    for (const a of actors(metres, seconds, walk)) {
      const lane = a.direction * 1.47;
      if (
        width < 5 ||
        bits & ONE_WAY ||
        (walk && Math.abs(lane - offset) < 1.37)
      )
        continue;
      const p = at(a.station / 480),
        n = a.index % 10;
      cars.push([
        a.id,
        p.x * 69 + lane,
        0.00016 * 69,
        p.z * 69,
        n < 2 ? 2 : n < 6 ? 1 : 0,
      ]);
    }
    row.traffic = { seconds, walk, cars };
  }
  const replay = () => trafficRays(row, viewport, samples, at, 480);
  const cast = replay();
  function check(forward, side = direction) {
    const p = at((station + forward) / 480);
    p.x += (side * 1.47) / 69;
    const ndc = p.clone().project(camera);
    return cast(p, [(ndc.x + 1) * 125 - 0.5, (1 - ndc.y) * 271 - 0.5]);
  }
  return { row, check, replay };
}

test("手前の車体・接地影と反対車線、別姿勢の再生後も同じ判定", () => {
  const a = fixture();
  assert.ok(a.check(4).body);
  assert.ok(a.check(0).disc);
  assert.ok(!a.check(4, 1).body);
  assert.ok(!fixture({ width: 4 }).check(4).body);
  assert.ok(!fixture({ bits: ONE_WAY | 64 }).check(4).body);
  assert.ok(a.check(4).body);
  a.row.traffic = current ? undefined : {};
  assert.throws(a.replay, /Check build/);
});
test("歩行中の順走車と歩行線の保護、時計の不一致", () => {
  const a = fixture({ walk: true });
  if (!current) {
    assert.ok(!a.check(4).body);
    assert.ok(a.check(4, -1).body);
    return;
  }
  assert.ok(a.check(4).body);
  assert.ok(!fixture({ walk: true, offset: 1.47 }).check(4).body);
  a.row.traffic.seconds += 0.5;
  assert.throws(a.replay, /Vehicle/);
});
