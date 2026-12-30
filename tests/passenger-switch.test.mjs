import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Network } from "../foot.ts";
import { routeLocation, walkingPoint } from "../explore.ts";
import { meetingPlace } from "../meeting.ts";
import { ridePoints, stationGoal, switchGoal } from "../drive/ride-access.ts";
import { validateRide } from "../drive/state.ts";

const airport = meetingPlace("a01");
const asahibashi = meetingPlace("r06");
const stations = [asahibashi, meetingPlace("r01")];
function prepare(selected, mode = "car", input = {}) {
  const { to } = ridePoints(mode, [airport, selected], input);
  const route = { length: 10, path: [routeLocation(airport), routeLocation(to)], gaps: [0, 0] };
  const ride = { area: 0, name: to.name, to: routeLocation(to), mode, noSteps: true, route };
  if (stationGoal(mode, selected, to)) ride.stationGoal = true;
  assert.ok(validateRide(ride));
  return Object.freeze(structuredClone(ride));
}

test("駅の代表点と徒歩通路は元の選択から毎回解決し、検索中や失敗時に元の案内を変えない", () => {
  for (const selected of stations) for (const mode of ["car", "walk"]) {
    const ride = prepare(selected, mode);
    assert.equal(ride.stationGoal, true);
    const original = structuredClone(ride);
    const byCar = mode !== "car";
    // Discard the first request as on failure, retry, switch back and continue.
    for (const car of [byCar, byCar, !byCar, byCar, !byCar]) {
      const point = car ? selected : walkingPoint(selected);
      const goal = switchGoal(ride, car);
      assert.deepEqual(goal, {
        name: point.name,
        request: { area: 0, noSteps: true, to: routeLocation(point) },
      });
      assert.notEqual(goal.request.to, ride.to);
      assert.deepEqual(ride, original);
    }
  }
});

test("手動で選んだ通路・ピン・同名保存地点・引き継いだ経路の端点は切替時も固定", () => {
  const gate = walkingPoint(asahibashi);
  const fixed = [gate, airport, meetingPlace("r08")];
  for (const kind of ["駅", "座標", "ピン", "地図で指定", "住居表示", "地番", "自宅"])
    fixed.push({ ...asahibashi, kind }, { ...gate, kind });
  for (const selected of fixed) for (const mode of ["car", "walk"]) {
    const ride = prepare(selected, mode);
    assert.equal(ride.stationGoal, undefined);
    for (const car of [true, false]) {
      const goal = switchGoal(ride, car);
      assert.equal(goal.name, selected.name);
      assert.deepEqual(goal.request.to, routeLocation(selected));
    }
  }
  const walk = { length: 10, gaps: [0, 0] };
  const inherited = prepare(asahibashi, "walk", { from: airport, to: asahibashi, walk });
  assert.equal(inherited.stationGoal, undefined);
  assert.equal(switchGoal(inherited, false).name, asahibashi.name);
  const ride = prepare(asahibashi);
  for (const change of [
    { stationGoal: "旭橋駅" }, { stationGoal: 1 }, { stationGoal: null },
    { pilot: true }, { parkingAhead: true }, { area: 1 },
  ]) assert.equal(validateRide({ ...ride, ...change }), false);
  for (const change of [
    { name: "旭橋" }, { to: { ...ride.to, lon: ride.to.lon + 0.00001 } },
    { to: { ...ride.to, campus: true } }, { to: { ...ride.to, facility: true } },
  ]) {
    const stale = { ...ride, ...change };
    const goal = switchGoal(stale, false);
    assert.equal(goal.name, stale.name);
    assert.deepEqual(goal.request.to, stale.to);
  }
});

test("那覇バスターミナル付近から旭橋駅への車→徒歩は通常の徒歩経路と同じ通路で終わる", () => {
  const data = gunzipSync(readFileSync("public/walk-0.bin"));
  const graph = new Network(Uint8Array.from(data).buffer, "walk");
  const from = routeLocation(meetingPlace("b01"));
  const ride = prepare(asahibashi);
  const { request } = switchGoal(ride, false);
  const wanted = routeLocation(walkingPoint(asahibashi));
  assert.notDeepEqual(request.to, ride.to);
  const route = graph.route(from, request.to, request.noSteps);
  assert.ok(route && route.length > 100 && route.length < 370);
  assert.deepEqual(route, graph.route(from, wanted, true));
});
