import test from "node:test";
import assert from "node:assert/strict";
import { landmarkPoints, walkingPoint } from "../explore.ts";
import { outingPage, entryAdvice } from "../outing.ts";
import { travelResult } from "../route-view.ts";
import { createClock } from "../arrival.ts";
import { parkingLeg } from "../parking-legs.ts";
import { swapTrip } from "../trip-pins.ts";

const station = name => landmarkPoints.find(p => p.kind === "駅" && p.name === name);
const lot = { name: "駐車場", kind: "駐車場", lon: 127.67, lat: 26.21 };
const trip = () => ({
  origin: station("那覇空港駅"), destination: station("旭橋駅"), via: lot,
  mode: "walk", motor: true, daily: true, pace: 80, reverse: true,
  clock: createClock(), trips: [], tripIndex: 0,
});

test("駅の通路は歩く側だけに適用。車・徒歩のどちらの詳細でも旅程全体では同じ発着地", () => {
  for (const back of [false, true]) {
    const p = trip();
    if (back) swapTrip(p);
    const footSide = back ? "from" : "to", other = back ? "to" : "from";
    for (const motor of [true, false]) {
      p.motor = motor;
      const html = outingPage(p, undefined, "", "");
      assert.ok(html.includes(walkingPoint(station("旭橋駅")).name));
      assert.ok(!html.includes(walkingPoint(station("那覇空港駅")).name));
      if (motor) {
        assert.equal(parkingLeg(p)[other].name, "那覇空港駅");
        assert.doesNotMatch(entryAdvice(p), /徒歩の発着点/);
      } else {
        assert.equal(parkingLeg(p)[footSide].name, "旭橋駅 連絡通路");
        assert.match(entryAdvice(p), /旭橋駅 連絡通路.*歩道橋の間は計算に含みません/);
      }
    }
  }
});

test("駐車後の逆算は駐車場を歩いて出る時刻。入替で車区間が後に来たら、区間だけの時刻を出さない", () => {
  const p = trip();
  p.motor = false;
  p.clock.back.time = "09:15";
  p.walk = { length: 800, path: [lot, walkingPoint(p.destination)], gaps: [2,3] };
  const html = travelResult(p);
  assert.match(html, /駐車場からの出発.*08:55 出発/);
  assert.match(html, /駐車後に歩き始める時刻/);
  assert.match(html, /駐車場を出る目安.*08:55/);
  swapTrip(p);
  p.walk.path.reverse();
  assert.doesNotMatch(travelResult(p), /time-card|08:55/);
  p.via = p.parkingBack = undefined;
  assert.match(travelResult(p), /出発時刻を逆算.*08:55 出発/);
  assert.doesNotMatch(travelResult(p), /駐車後に歩き始める時刻/);
});
