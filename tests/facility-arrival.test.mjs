import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Network } from "../foot.ts";
import { findPlaces, routeLocation } from "../explore.ts";

// A two-way street with an outbound-only driveway. A chain with several
// segments makes an immediate "has some incoming edge" check insufficient.
function fixture(inbound = false, loop = false, noExit = false) {
  const xy = Array.from({ length: 70 }, (_, i) => [i * 90, 0]);
  xy.push([2970, 970], [3050, 970], [3400, 970]);
  const links = xy.map((_, i) =>
    i < 70
      ? [i - 1, i + 1].filter((j) => j >= 0 && j < 70)
      : [i < 72 ? i + 1 : 45],
  );
  if (inbound) links[32].push(70);
  if (loop) links[72].push(70);
  if (noExit) {
    links[72] = [];
    links[45].push(72);
  }
  const bytes = [];
  function write(v) {
    let x = ((v << 1) ^ (v >> 31)) >>> 0;
    while (x >= 128) {
      bytes.push((x & 127) | 128);
      x >>>= 7;
    }
    bytes.push(x);
  }
  for (const axis of [0, 1]) {
    let old = 0;
    for (const p of xy) {
      write(p[axis] - old);
      old = p[axis];
    }
  }
  bytes.push(...links.map((a) => a.length));
  links.forEach((a, i) => a.forEach((j) => write(j - i)));
  const buffer = new ArrayBuffer(12 + bytes.length);
  const header = new DataView(buffer);
  header.setUint32(0, 0x52494445);
  header.setUint32(4, xy.length, true);
  header.setUint32(8, links.flat().length, true);
  new Uint8Array(buffer, 12).set(bytes);
  return new Network(buffer, "car");
}

test("車だけの出口に近い施設の到着と出発を区別し、正確な指定点は引き直さない", () => {
  const car = fixture();
  const from = car.coord(0);
  const destination = { lon: 0.00325, lat: 0.001 };
  const facility = routeLocation({
    ...destination,
    kind: "商店",
    name: "テスト",
  });
  const leg = car.route(from, facility);
  assert.ok(leg);
  assert.ok(leg.gaps[1] > 110 && leg.gaps[1] < 111);
  assert.equal(leg.path.at(-1).lat, 0);
  assert.ok(leg.length > 360 && leg.length < 363);
  assert.equal(leg.refs.length, leg.path.length - 1);
  for (const kind of [
    "駐車場",
    "地図で指定",
    "現在地",
    "住所",
    "住居表示",
    "地番",
    "自宅",
    "座標",
  ]) {
    assert.equal(
      car.route(from, routeLocation({ ...destination, kind, name: "テスト" })),
      null,
      kind,
    );
  }
  assert.equal(car.route(from, { ...facility, campus: true }), null);
  assert.equal(car.route(from, { ...facility, lat: 0.0019 }), null);
  assert.equal(car.routes(from, [facility], false, 350)[0], null);
  assert.ok(car.route(facility, from).gaps[0] < 5);
  assert.ok(car.route(car.coord(70), facility).gaps[1] < 5);
  assert.ok(fixture(true).route(from, facility).gaps[1] < 5);
  // A one-way cycle has incoming links but no entrance from this street.
  const cycle = fixture(false, true);
  assert.ok(cycle.route(from, facility).gaps[1] > 110);
  // A source trapped on a short outbound dead end cannot claim the rest
  // of the network. One disconnected pair must never become a route.
  const dead = fixture(false, false, true);
  assert.equal(dead.route(dead.coord(71), { ...facility, lat: 0 }), null);
  // Finite ranges never authorize a substitution if the scan is incomplete.
  assert.equal(car.routes(from, [facility], false, 600)[0], null);
});

test("ライカム周辺の車道は進入方向を守り、施設内の距離は加えない", () => {
  const car = new Network(
    Uint8Array.from(gunzipSync(readFileSync("public/car-0.bin"))).buffer,
    "car",
  );
  const from = { lon: 127.680955, lat: 26.21199 };
  const site = routeLocation(findPlaces("AEON MALL Okinawa Rycom")[0]);
  const destinations = [site, { ...site, approximateArrival: false }];
  const [leg, pin] = car.routes(from, destinations);
  assert.equal(pin, null);
  assert.ok(leg && leg.length > 15000 && leg.length < 22000);
  assert.ok(leg.gaps[1] > 130 && leg.gaps[1] < 145);
  assert.notEqual(leg.path.at(-1).lat, site.lat);
  assert.ok(car.route(site, from).gaps[0] < 80);
  assert.ok(Math.abs(car.route(from, site).length - leg.length) < 0.01);
});
