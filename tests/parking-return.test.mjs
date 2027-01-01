import test from "node:test";
import assert from "node:assert/strict";
import { legPins, setTripPoint, swapTrip } from "../trip-pins.ts";
import { parkingBounds, parkingLeg, parkingQueryLeg } from "../parking-legs.ts";
import { legMinutes, linkedRoute, previewLeg, transferStrip } from "../parking-map.ts";
import { routeLocation } from "../explore.ts";
import { outingPage } from "../outing.ts";
import { createClock } from "../arrival.ts";
import { miniRoute, travelResult } from "../route-view.ts";
import { nextParkingMode, validateRide } from "../drive/state.ts";

const point = (lon, name) => ({ lon, lat: 26.21, name, kind: "ピン" });
const origin = point(127.63, "ホテル"),
  destination = point(127.68, "公園"),
  via = {
    ...point(127.679, "駐車場Ａ"),
    kind: "駐車場",
    carExit: { lon: 127.6792, lat: 26.2101 },
  },
  exit = { ...via, ...via.carExit };
const trip = () => ({
  daily: true, origin, destination, via, mode: "walk", motor: false,
  trips: [], tripIndex: 0, pace: 60, kph: 40, noSteps: true, clock: createClock(),
});

test("入替で駐車場を保持し、徒歩で戻った後は車の出口を使う。再入替で往路へ戻る", () => {
  const p = trip();
  swapTrip(p);
  assert.strictEqual(p.via, via);
  assert.equal(p.motor, false);
  assert.equal(p.parkingBack, true);
  assert.deepEqual(legPins(p), ["from", "via"]);
  assert.deepEqual(parkingLeg(p), { from: destination, to: via });
  const html = outingPage(p, undefined, "", "");
  assert.match(html, /① 徒歩で駐車場へ.*② 車で目的地へ/s);
  assert.match(html, /出口付近/);
  assert.match(travelResult(p), /adjustPoint" data-key="from"/);
  assert.match(miniRoute(p), /駐車場Ａ/);
  p.motor = true;
  assert.deepEqual(legPins(p), ["via", "to"]);
  assert.deepEqual(parkingLeg(p), { from: exit, to: origin });
  assert.match(miniRoute(p), /ホテル/);
  setTripPoint(p, "from", destination);
  assert.equal(p.motor, false);
  setTripPoint(p, "to", origin);
  assert.equal(p.motor, true);
  swapTrip(p);
  assert.equal(p.motor, true);
  assert.strictEqual(p.via, via);
  assert.deepEqual(parkingLeg(p), { from: origin, to: via });
  const direct = { ...trip(), via: undefined, mode: "bus" };
  swapTrip(direct);
  assert.equal(direct.mode, "bus");
  assert.equal(direct.parkingBack, undefined);
  assert.strictEqual(direct.origin, destination);
});

test("駐車場からの帰りも比較・詳細・重ね図・３Ｄで同じ方向、速度、出入口を使う", async () => {
  const leg = (from, to, length) => ({ length, path: [from, to], gaps: [8, 12] });
  const p = trip();
  for (const back of [false, true]) {
    if (back) swapTrip(p);
    const car = back ? leg(exit, origin, 5100) : leg(origin, via, 4500);
    const walk = back ? leg(destination, via, 200) : leg(via, destination, 160);
    const routes = back ? [walk, car] : [car, walk];
    for (const motor of [false, true]) {
      const { from, to } = parkingLeg({ ...p, motor });
      const estimate = parkingQueryLeg(p.origin, p.destination, [{ point: via }], motor, back);
      assert.equal(estimate.motor, motor);
      const pair = [estimate.from, estimate.targets[0]];
      if (estimate.reverse) pair.reverse();
      assert.deepEqual(pair, [routeLocation(from), routeLocation(to)]);
      const map = await linkedRoute({ ...p, motor, car, walk }, async request => {
        const missing = parkingLeg({ ...p, motor: !motor });
        assert.deepEqual(request.from, routeLocation(missing.from));
        assert.deepEqual(request.to, routeLocation(missing.to));
        assert.equal(request.mode, motor ? "walk" : "car");
        assert.equal(request.noSteps, true);
        return { route: motor ? walk : car };
      });
      assert.deepEqual(map.legs, routes);
      assert.deepEqual(legMinutes(map, p), back ? [4, 8] : [7, 3]);
      const preview = previewLeg(map, motor ? "car" : "walk");
      assert.deepEqual(preview.from, from);
      assert.deepEqual(preview.to, to);
      assert.strictEqual(preview.route, motor ? car : walk);
      assert.equal(preview.color, motor ? "#145ab7" : "#007253");
      const strip = transferStrip(map, p);
      assert.match(strip, back ? /徒歩 4分.*車 8分/s : /車 7分.*徒歩 3分/s);
      assert.ok(parkingBounds(map).includes(origin));
      map.parking.around = true;
      const zoom = parkingBounds(map);
      assert.ok(zoom.includes(via) && zoom.includes(destination) && !zoom.includes(origin));
      if (back) assert.ok(zoom.includes(exit));
    }
  }
  assert.equal(await linkedRoute({ ...p, walk: leg(destination, via, 200) },
    async () => ({ error: true })), undefined);
  assert.equal(await linkedRoute({ ...p, walk: leg(destination, via, 200), destination: { ...origin, lon: 125.3, lat: 24.8 } },
    async () => assert.fail("離島への駐車場経由は重ねない")), undefined);
});

test("駐車後と車への復帰を区別する。区間の遷移だけを伝え、逆の交通手段や試走には適用しない", () => {
  const ride = { mode: "walk", area: 0, to: routeLocation(via), name: via.name,
    route: { length: 100, path: [destination, via].map(routeLocation), gaps: [5, 4] },
    pickupAhead: true };
  assert.ok(validateRide(ride));
  assert.equal(nextParkingMode(ride), "car");
  for (const invalid of [{ mode: "car" }, { parkingAhead: true }, { pilot: true },
    { stationGoal: true }, { pickupAhead: 1 }, { pickupAhead: false }])
    assert.equal(validateRide({ ...ride, ...invalid }), false);
  const outward = { ...ride, pickupAhead: undefined, parkingAhead: true, mode: "car" };
  assert.ok(validateRide(outward));
  assert.equal(nextParkingMode(outward), "walk");
  assert.equal(validateRide({ ...outward, mode: "walk" }), false);
  assert.equal(nextParkingMode({ ...outward, parkingAhead: false }), undefined);
});
