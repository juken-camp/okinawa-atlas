import test from "node:test";
import assert from "node:assert/strict";
import { legPins, setTripPoint, tripPoint } from "../trip-pins.ts";
import { parkingLeg } from "../parking-legs.ts";
import { outingPage } from "../outing.ts";
import { travelResult } from "../route-view.ts";

const point = (lon, name) => ({ lon, lat: 26.21, name, kind: "ピン" });
const origin = point(127.66, "自宅"),
  destination = point(127.68, "公園"),
  via = {
    ...point(127.679, "駐車場"),
    kind: "駐車場",
    carExit: { lon: 127.6792, lat: 26.2101 },
    amenity: "設備の記録",
  };
const near = { ...point(127.6791, "別の指定点"), lat: 26.21003 };
const trip = (motor) => ({
  daily: true, origin, destination, via, mode: "walk", motor,
  trips: [], tripIndex: 0, pace: 80, kph: 30,
});

test("区間の発着点と全体のピンを区別し、駐車場調整時に他の地点や元の資料を書き換えない", () => {
  for (const motor of [true, false]) {
    const keys = motor ? ["from", "via"] : ["via", "to"];
    for (const i of [0, 1]) {
      const p = trip(motor);
      assert.deepEqual(legPins(p), keys);
      const key = keys[i];
      const leg = parkingLeg(p);
      assert.strictEqual(tripPoint(p, key), i ? leg.to : leg.from);
      setTripPoint(p, key, near);
      assert.equal(p.motor, motor);
      assert.strictEqual(p.origin, key === "from" ? near : origin);
      assert.strictEqual(p.destination, key === "to" ? near : destination);
      if (key === "via") {
        assert.ok(p.via && !p.via.carExit && !p.via.amenity);
        assert.match(p.via.name, /指定点/);
        assert.ok(via.carExit && via.amenity);
        assert.strictEqual(parkingLeg({ ...p, motor: true }).to, p.via);
        assert.strictEqual(parkingLeg({ ...p, motor: false }).from, p.via);
      } else assert.strictEqual(p.via, via);
      assert.equal((i ? parkingLeg(p).to : parkingLeg(p).from).lon, near.lon);
    }
  }
  const p = trip(false);
  setTripPoint(p, "from", near);
  assert.equal(p.motor, true);
  setTripPoint(p, "to", near);
  assert.equal(p.motor, false);
  assert.strictEqual(p.via, via);
  const direct = { ...trip(true), via: undefined };
  setTripPoint(direct, "to", near);
  assert.equal(direct.motor, true);
  assert.deepEqual(legPins(direct), ["from", "to"]);
});

const adjust = (html) =>
  [...html.matchAll(/data-act="adjustPoint" data-key="([^"]+)"/g)].map(m => m[1]);

test("駐車場経由の道路が同一点、または未接続なら、該当区間を修正できる", () => {
  const same = { length: 0, gaps: [4, 7], path: [near] };
  for (const motor of [true, false]) {
    const planning = trip(motor);
    const failed = travelResult(planning);
    if (!motor) {
      assert.deepEqual(adjust(failed), ["via"]);
      assert.match(failed, /駐車場の位置を調整/);
    }
    const result = travelResult({ ...planning, walk: same, car: same });
    assert.deepEqual(adjust(result), legPins(planning));
    assert.match(result, /駐車場を地図で調整/);
    const page = outingPage(planning, undefined, "", "");
    assert.deepEqual(adjust(page), ["from", "to", "via"]);
    assert.doesNotMatch(result, /route-drive/);
    const simple = { ...planning, via: undefined, walk: same, car: same };
    assert.deepEqual(adjust(travelResult(simple)), ["from", "to"]);
  }
});
