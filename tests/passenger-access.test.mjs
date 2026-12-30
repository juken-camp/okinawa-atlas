import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { findPlaces, prepareSearch, routeLocation, sourceLandmark, walkingPoint } from "../explore.ts";
import { rideEntryHint, rideGapLine, ridePoints, rideRepresentative } from "../drive/ride-access.ts";
import { createClock } from "../arrival.ts";
import { Network } from "../foot.ts";
import { loadDistricts } from "../locality.ts";
import { findMeetings, meetingOffer, meetingPlace } from "../meeting.ts";
import { parkIndex } from "../parking-search.ts";
import { parkingLeg } from "../parking-legs.ts";
import { parentPlace, passengerPoints, stationAccess } from "../passenger-access.ts";
import { placeNames, travelResult } from "../route-view.ts";
import { entryAdvice } from "../outing.ts";
import { railway } from "../transit.ts";

const airport = meetingPlace("a01");
const airportStation = meetingPlace("r01");
const asahibashi = meetingPlace("r06");
const busTerminal = meetingPlace("b01");
const walk = p => routeLocation(walkingPoint(p));
const gate = label => passengerPoints.find(({ p }) => p.name.includes(label)).p;
const network = area => new Network(Uint8Array.from(
  gunzipSync(readFileSync("public/walk-" + area + ".bin"))).buffer);

test("旅客用の目印は単独で選べる。駅、乗り場、個人の保存地点、共有の掲載施設を混同しない", () => {
  assert.equal(passengerPoints.length, 17);
  assert.equal(new Set(passengerPoints.map(({ p }) => p.name)).size, 17);
  for (const { p } of passengerPoints) {
    assert.ok(parentPlace(p));
    assert.equal(findPlaces(p.name)[0], p, p.name);
    assert.equal(sourceLandmark(p), undefined);
    assert.equal(meetingOffer({ origin: airport, destination: p, mode: "walk" }), undefined);
    assert.deepEqual(meetingOffer({ origin: p, destination: airport, mode: "walk" }), { to: airport });
  }
  assert.equal(findMeetings("").length, 157);
  assert.equal(findPlaces("駅").length, 19);
  assert.equal(findPlaces("旭橋駅 出入口")[0], stationAccess("旭橋駅"));
  assert.equal(findPlaces("美栄橋駅 出入口").length, 2);
  assert.equal(findPlaces("Miebashi Station North Exit")[0], gate("美栄橋駅 北口"));
  assert.equal(findPlaces("美栄橋駅 南口")[0], gate("美栄橋駅 南口"));
  assert.equal(findPlaces("那覇空港駅")[0], airportStation);
  const doors = findPlaces("那覇空港 出入口");
  assert.deepEqual(doors, [gate("1階"), gate("2階"), gate("3階")]);
  assert.deepEqual(findPlaces("那覇空港出入口"), doors);
  assert.match(placeNames(doors), /ゆいレール駅への連絡通路/);
});

test("徒歩と駐車後の徒歩だけ駅の通路を使う。車、乗車駅、ピン、保存地点の座標は維持", () => {
  const route = { origin: airportStation, destination: asahibashi, mode: "walk" };
  const from = stationAccess(airportStation.name), to = stationAccess(asahibashi.name);
  assert.deepEqual(parkingLeg(route), { from, to });
  assert.deepEqual(parkingLeg({ ...route, via: airport }), { from: airport, to });
  for (const option of [{ motor: true }, { mode: "rail" }, { mode: "bus" }]) {
    assert.deepEqual(parkingLeg({ ...route, ...option }), { from: airportStation, to: asahibashi });
  }
  for (const kind of ["駅", "自宅", "学校", "ピン", "現在地", "住所"]) {
    const point = { ...asahibashi, kind };
    assert.equal(walkingPoint(point), point);
  }
  assert.equal(walk(airportStation).facility, false);
  assert.match(entryAdvice({ ...route, origin: gate("2階"), motor: true }), /3階・乗降専用/);
  assert.match(entryAdvice({ ...route, destination: gate("北口"), motor: true }), /歩行者用/);
});

test("３Ｄ下見の徒歩は確認済みの通路だけを使い、車・保存地点・指定ピンは入れ替えない", () => {
  const ends = Object.freeze([airportStation, asahibashi]);
  const foot = ridePoints("walk", ends, {});
  assert.equal(foot.from, stationAccess("那覇空港駅"));
  assert.equal(foot.to, stationAccess("旭橋駅"));
  assert.ok(!rideRepresentative(foot.from) && !rideRepresentative(foot.to));
  assert.ok(rideRepresentative(airport));
  const miebashi = meetingPlace("r08");
  assert.equal(ridePoints("walk", [miebashi, airport], {}).from, miebashi);
  assert.ok(rideRepresentative(miebashi));
  assert.match(rideEntryHint("walk", foot.from, foot.to), /駅の出入口と歩道橋の間は計算に含みません/);
  assert.match(rideEntryHint("walk", airport, foot.from), /駅や施設の中の移動は含みません/);
  assert.match(rideEntryHint("car", foot.from, foot.to), /歩行者用/);
  assert.match(rideEntryHint("car", gate("2階"), airportStation), /3階・乗降専用/);
  const car = ridePoints("car", ends, {});
  assert.equal(car.from, airportStation);
  assert.equal(car.to, asahibashi);
  assert.ok(rideRepresentative(car.from) && rideRepresentative(car.to));
  assert.equal(rideEntryHint("car", car.from, car.to), "");
  for (const kind of ["駅", "ピン", "自宅", "座標", "住居表示", "地番"]) {
    const alias = { ...asahibashi, kind };
    const leg = ridePoints("walk", [alias, airport], {});
    assert.equal(leg.from, alias);
    assert.equal(rideRepresentative(alias), false);
    assert.equal(rideEntryHint("walk", leg.from, leg.to), "");
  }
  const door = gate("北口");
  assert.equal(ridePoints("walk", [door, airport], {}).from, door);
  assert.equal(ridePoints("walk", [airport, door], {}).to, door);
  const parks = parkIndex([], JSON.parse(gunzipSync(readFileSync("public/parking-access.bin"))));
  const p1 = parks.sites.find(p => p.point.name === "那覇空港P1駐車場").point;
  assert.ok(p1.carExit);
  assert.deepEqual(ridePoints("car", [p1, airport], {}).from, { ...p1, ...p1.carExit });
  assert.equal(ridePoints("walk", [p1, airport], {}).from, p1);
  assert.equal(ridePoints("car", [airport, p1], {}).to, p1);
});

test("３Ｄ下見では選び直した同座標のピンに施設経路を引き継がない", () => {
  const from = { name: "県庁付近", kind: "座標", lon: 127.680955, lat: 26.21199 };
  const to = meetingPlace("s02");
  const car = { length: 18131, gaps: [51.27, 135.86] };
  const input = { from, to, car };
  assert.equal(ridePoints("car", [from, to], input).route, car);
  assert.equal(ridePoints("car", [to, from], input).route, undefined);
  assert.equal(ridePoints("walk", [from, to], input).route, undefined);
  for (const kind of ["地図で指定", "座標", "住居表示", "地番"]) {
    const pin = { ...to, kind };
    const leg = ridePoints("car", [from, pin], input);
    assert.equal(leg.route, undefined);
    assert.equal(leg.to, pin);
    assert.equal(ridePoints("car", [{ ...from, kind }, to], input).route, undefined);
  }
  const walk = { length: 760, gaps: [4.3, 0.93] };
  const supplied = { from: airport, to: airportStation, walk };
  const kept = ridePoints("walk", [airport, airportStation], supplied);
  assert.equal(kept.to, airportStation);
  assert.equal(kept.route, walk);
});

test("３Ｄ下見の開始表示は名称とは別に道路までの直線距離を発着別に示す", () => {
  const line = (...gaps) => rideGapLine({ length: 18131, gaps });
  assert.equal(line(51.27, 135.86), "未計算（直線）　出発地 約51 m・目的地 約136 m");
  assert.equal(line(0, 5), "未計算（直線）　目的地 約5 m");
  assert.equal(line(15, 0), "未計算（直線）　出発地 約15 m");
  assert.equal(line(0.3, 5), "未計算（直線）　出発地 1 m未満・目的地 約5 m");
  assert.equal(line(4.99, 0), "");
});

test("空港連絡通路・旭橋駅と那覇バスターミナルの両方向は収録された実際の歩道を使う", () => {
  const net = network(0);
  for (const noSteps of [false, true]) {
    for (const [a, b, limit] of [
      [airportStation, airport, 300], [airportStation, gate("2階"), 160],
      [asahibashi, busTerminal, noSteps ? 370 : 200],
    ]) {
      for (const [start, end] of [[a, b], [b, a]]) {
        const { from, to } = ridePoints("walk", [start, end], {});
        assert.deepEqual({ from, to }, parkingLeg({ origin: start, destination: end, mode: "walk" }));
        const r = net.route(routeLocation(from), routeLocation(to), noSteps);
        assert.deepEqual(r, net.route(walk(start), walk(end), noSteps));
        assert.ok(r && r.length >= 100 && r.length < limit, start.name + " → " + end.name);
        assert.ok(r.path.length >= 3 && r.gaps.every(m => m < 10));
      }
    }
    const trip = railway(net, routeLocation(airportStation), routeLocation(busTerminal), 80, noSteps);
    assert.equal(trip.board, airportStation.name);
    assert.equal(trip.exit, asahibashi.name);
    assert.deepEqual(trip.fare.slice(0, 2), [290, 11]);
    assert.equal(trip.legs[0].length, 0);
    assert.deepEqual(trip.legs[2], net.route(walk(asahibashi), walk(busTerminal), noSteps));
    const html = travelResult({ mode: "rail", trips: [trip], tripIndex: 0, pace: 80, daily: true, clock: createClock() });
    assert.match(html, /連絡通路から。駅の出入口と歩道橋の間は計算に含みません/);
    assert.doesNotMatch(html, /未計算区間は計 0 m/);
    assert.match(html, noSteps ? /約16分/ : /約14分/);
  }
});

test("全辞書で旅客用の空港・港を先に表示し、バス停、別の埠頭、国際線棟も選べる", async t => {
  const initial = globalThis.window;
  globalThis.window = { setTimeout };
  t.after(() => {
    if (initial === undefined) delete globalThis.window;
    else globalThis.window = initial;
  });
  t.mock.method(globalThis, "fetch", async path => {
    assert.match(path, /^\.\/[a-z0-9-]+\.bin$/);
    return new Response(readFileSync("public/" + path));
  });
  await loadDistricts();
  assert.equal(await prepareSearch(() => {}), false);
  for (const [q, id] of [
    ["OKA", "a01"], ["UEO", "a02"], ["MMY", "a03"], ["ISG", "a04"],
    ["Naha Bus Terminal", "b01"], ["なはばすたーみなる", "b01"], ["なはふとう", "f06"], ["Naha Port", "f06"],
    ["ユーグレナ石垣港離島ターミナル", "f01"], ["本部港", "f04"],
  ]) assert.equal(sourceLandmark(findPlaces(q)[0]), meetingPlace(id), q);
  for (const { p } of passengerPoints) assert.equal(findPlaces(p.name)[0], p, p.name);
  const [terminal, station] = findPlaces("那覇空港");
  assert.equal(terminal, airport);
  assert.equal(station, airportStation);
  assert.deepEqual(findPlaces("Naha Airport").slice(0, 2), [airport, airportStation]);
  assert.equal(findPlaces("那覇空港国際線旅客ターミナル")[0], gate("3階"));
  assert.ok(findPlaces("那覇空港国内線ターミナル").some(p => p.kind === "バス停"));
  assert.equal(findPlaces("那覇空港国内線ターミナル")[0].kind, "出入口");
  assert.ok(findPlaces("本部港").some(p => p.kind === "バス停"));
  assert.ok(findPlaces("本部港").some(p => p.kind === "駐車場"));
  assert.equal(findPlaces("本部港")[1], gate("中央出入口"));
  for (const query of ["泊港", "Tomari Port", "とまりん"]) {
    assert.deepEqual(findPlaces(query).slice(0, 2), [gate("とまりん"), gate("北岸")]);
  }
  assert.equal(findPlaces("新石垣空港 国際線")[0].kind, "旅客棟");
  assert.equal(findPlaces("空港").some(p => /飛行場|場外/.test(p.name)), false);
  assert.equal(findPlaces("港").every(p => p.kind === "港"), true);
  assert.equal(findPlaces("SHI")[0].name, "下地島空港");
  assert.deepEqual(findMeetings("SHI"), []);
  assert.deepEqual(findMeetings("ISG"), [["a04", meetingPlace("a04")]]);
  const stops = findPlaces("みやこ下地島空港 バス停");
  assert.deepEqual(stops.map(p => p.ref), ["bs2486", "bs2487"]);
  assert.match(placeNames(stops), /2022年度資料.*宮古協栄バス.*中央交通/s);
  assert.equal(findPlaces("みやこ下地島空港ターミナル")[0], stops[0]);
  const leg = network(2).route(walk(meetingPlace("a03")), walk(stops[0]));
  assert.ok(leg?.length > 15000 && leg.gaps[1] < 2);
});
