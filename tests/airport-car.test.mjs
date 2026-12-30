import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { rideEntryHint, ridePoints } from "../drive/ride-access.ts";
import { findPlaces, routeLocation } from "../explore.ts";
import { Network } from "../foot.ts";
import { meetingPlace } from "../meeting.ts";
import { carResult, entryAdvice } from "../outing.ts";
import { parkIndex } from "../parking-search.ts";
import { parentPlace, passengerPoints } from "../passenger-access.ts";

const airport = meetingPlace("a01");
const terminal = meetingPlace("b01");
const doors = passengerPoints.map(row => row.p).filter(p => parentPlace(p) === "那覇空港");
const official = 'href="https://www.naha-airport.co.jp/access/car/"';
const drive = (origin, destination) => ({ origin, destination, motor: true });

test("那覇空港の代表点と歩行者用出入口で、一般車の乗降条件を往復とも案内", () => {
  assert.equal(doors.length, 3);
  for (const point of [airport, ...doors]) {
    for (const [from, to] of [[terminal, point], [point, terminal]]) {
      const page = entryAdvice(drive(from, to));
      const text = rideEntryHint("car", from, to);
      assert.match(text, /一般車用車寄せは国内線前のみ/);
      assert.match(text, /3階・乗降専用、駐車場側/);
      assert.match(text, /経路の端は乗降場所を示しません/);
      assert.match(text, /待つ場合は駐車場/);
      assert.equal(text.includes("歩行者用"), point !== airport);
      assert.ok(page.includes(text));
      assert.ok(page.includes(official));
      assert.match(page, /target="_blank" rel="noopener noreferrer"/);
      assert.doesNotMatch(rideEntryHint("walk", from, to), /車寄せ/);
      assert.doesNotMatch(entryAdvice({ origin: from, destination: to, mode: "walk" }), /車寄せ|https:/);
    }
  }
  assert.equal(entryAdvice(drive(airport, doors[2])).split(official).length, 2);
});

test("那覇空港駅、同じ位置の保存地点・バス停、別の空港に車寄せの案内を付けない", () => {
  const others = [
    meetingPlace("r01"), meetingPlace("a03"), ...[...doors, airport].map(p => ({ ...p })),
    ...["バス停", "地番", "自宅", "ピン", "駅"].map(kind => ({ ...airport, kind })),
  ];
  for (const point of others) {
    assert.equal(entryAdvice(drive(point, terminal)), "");
    assert.equal(rideEntryHint("car", terminal, point), "");
  }
});

test("駐車場から歩く場合は車の到着点に合わせ、空港の乗降場所へ誘導しない", () => {
  const parks = parkIndex([], JSON.parse(gunzipSync(readFileSync("public/parking-access.bin"))));
  const via = parks.sites.find(p => p.point.name === "那覇空港P1駐車場").point;
  for (const destination of [airport, ...doors]) {
    assert.equal(entryAdvice({ ...drive(terminal, destination), via }), "");
    assert.equal(rideEntryHint("car", terminal, via), "");
    assert.ok(entryAdvice({ ...drive(destination, terminal), via }).includes(official));
  }
});

test("国際線側の3階11番は歩行者用のまま。車経路の有無にかかわらず注意を表示", () => {
  const destination = findPlaces("那覇空港国際線ターミナル")[0];
  assert.ok(doors.includes(destination));
  assert.match(destination.name, /国際線側 3階 11番/);
  const { from, to } = ridePoints("car", [terminal, destination], {});
  assert.equal(from, terminal);
  assert.equal(to, destination);
  const graph = new Network(Uint8Array.from(gunzipSync(readFileSync("public/car-0.bin"))).buffer, "car");
  const route = graph.route(routeLocation(from), routeLocation(to));
  assert.ok(route?.length > 1 && route.gaps[1] > 0);
  for (const car of [route, { path: [route.path[0]], length: 0, gaps: [10, 20] }, undefined]) {
    const view = carResult({ ...drive(terminal, destination), car });
    assert.match(view, /国内線前のみ/);
    assert.ok(view.includes(official));
    assert.equal(view.includes("この道を３Ｄドライブ"), car === route);
  }
});
