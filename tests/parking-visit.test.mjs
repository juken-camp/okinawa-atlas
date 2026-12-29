import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import {
  parkIndex,
  findParks,
  parkingQuery,
  parkAnchor,
  parkingCandidates,
} from "../parking-search.ts";
import { Network } from "../foot.ts";
import { routeEstimates } from "../nearby.ts";
import {
  carDeparture,
  parkingLeg,
  orderParks,
  rankParks,
} from "../parking-legs.ts";
import { routeLocation } from "../explore.ts";
import { areaOf } from "../map-state.ts";
import { decodeBook, bookmarked } from "../place-book.ts";

const binary = (key) => gunzipSync(readFileSync(`public/${key}.bin`));
const civic = JSON.parse(binary("municipal-parking"));
const osm = JSON.parse(binary("parking-access"));
const index = parkIndex(civic, osm);
const center = { lon: 127.67947, lat: 26.21411, facility: true };
const find = (q) => findParks(index, parkingQuery(q), center).places;
const graph = (mode, i) => {
  const b = binary(mode + "-" + i);
  return new Network(
    b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
    mode,
  );
};
test("Parking catalogue keeps the two licences separate, recognises conditions and deduplicates a municipal garage", () => {
  assert.equal(civic.length, 9);
  assert.equal(osm.length, 186);
  assert.ok(civic.every((s) => typeof s[0] === "string"));
  assert.ok(osm.every((s) => Number.isSafeInteger(s[0])));
  assert.equal(index.sites.length, 194);
  assert.deepEqual(
    [0, 1, 2, 3].map(
      (i) => index.sites.filter((s) => areaOf(s.point) === i).length,
    ),
    [169, 4, 10, 11],
  );
  assert.equal(index.sites.filter((p) => p.restricted).length, 5);
  assert.equal(index.sites.filter((p) => p.point.carExit).length, 16);
  assert.equal(
    index.sites.filter((p) => /てだこ浦西駅/.test(p.label)).length,
    1,
  );
  assert.equal(parkingQuery("公園前"), undefined);
  assert.equal(find("公営 駐車場").length, 9);
  assert.equal(find("那覇空港 駐車場").length, 3);
  assert.equal(find("那覇空港 駐車場 P2")[0].name, "那覇空港P2駐車場");
  assert.equal(find("那覇市 車いす用 駐車場").length, 2);
  assert.match(find("ＥＶ充電　駐車場")[0].amenity, /普通車202台・車いす用2台/);
  assert.ok(
    find("宮古島市 24時間 駐車場").some((p) =>
      p.vicinity.includes("城辺字保良"),
    ),
  );
  assert.ok(find("Naha parking").every((p) => p.vicinity.startsWith("那覇市")));
  assert.ok(find("無料駐車場").every((p) => p.amenity.includes("無料の記載")));
  assert.ok(find("有料駐車場").every((p) => p.amenity.includes("有料")));
  assert.ok(find("宮古島市 駐車場").some((p) => /24\.\d+/.test(p.amenity)));
  assert.ok(!find("有料 無料 駐車場").length);
  assert.match(
    findParks(parkIndex(civic, [], true), parkingQuery("駐車場"), center).note,
    /一部/,
  );
});
test("Parking candidates never cross islands or promote restricted, same or distant points", () => {
  const a = index.sites.find((p) => p.restricted).point;
  const remote = index.sites.find((p) => areaOf(p.point) === 2).point;
  const anchor = index.sites.find((p) => p.label === "県民広場地下駐車場");
  assert.deepEqual(parkingCandidates(index, remote, center), []);
  assert.deepEqual(parkingCandidates(index, a, remote), []);
  assert.ok(parkingCandidates(index, center, a).every((p) => !p.restricted));
  assert.ok(!parkingCandidates(index, anchor.point, center).includes(anchor));
  assert.ok(!parkingCandidates(index, center, anchor.point).includes(anchor));
  assert.equal(
    parkingCandidates(index, { lon: 127.655, lat: 26.202 }, center).length,
    16,
  );
});
test("A trip via a car park keeps the original endpoints, uses its departure only for motor trips and validates stored exits", () => {
  const origin = find("那覇空港 P1 駐車場")[0],
    destination = find("那覇空港 P2 駐車場")[0],
    via = find("真栄田岬駐車場")[0];
  const source = { origin, destination, via };
  assert.ok(via.carExit && origin.carExit);
  const before = structuredClone(source);
  assert.deepEqual(parkingLeg({ ...source, motor: true }), {
    from: { ...origin, ...origin.carExit },
    to: via,
  });
  assert.deepEqual(parkingLeg({ ...source, motor: false }), {
    from: via,
    to: destination,
  });
  assert.deepEqual(parkingLeg({ origin, destination, motor: false }), {
    from: origin,
    to: destination,
  });
  assert.deepEqual(source, before);
  assert.equal(parkingLeg({ via, destination }), undefined);
  const saved = (point) =>
    bookmarked(decodeBook([{ point, alias: "帰り" }])[0]);
  assert.deepEqual(saved(origin).carExit, origin.carExit);
  assert.equal(saved({ ...origin, carExit: center }).carExit, undefined);
  assert.equal(saved({ ...origin, kind: "公園" }).carExit, undefined);
});
test("Both directions at Naha airport P1, P2 and P3 use the drivable network", () => {
  const car = graph("car", 0);
  for (const point of find("那覇空港 駐車場")) {
    const inbound = car.route(center, routeLocation(point));
    const outbound = car.route(routeLocation(carDeparture(point)), center);
    for (const trip of [inbound, outbound]) {
      assert.ok(trip.length > 3500 && trip.length < 6500);
      assert.ok(Math.max(...trip.gaps) < 100);
    }
    if (point.name.includes("P1")) {
      assert.equal((inbound.length / 1000).toFixed(2), "4.53");
      assert.equal((outbound.length / 1000).toFixed(2), "5.02");
    }
  }
});
test("Combined parking comparisons match full directed paths on all four island networks", () => {
  const references = [
    [127.680773, 26.213108, 834, 477],
    [126.816042, 26.341031, 723, 467],
    [125.429741, 24.72915, 953, 466],
    [124.155388, 24.337798, 783, 375],
  ];
  for (const [i, [lon, lat, driven, foot]] of references.entries()) {
    const walk = graph("walk", i),
      car = graph("car", i);
    const from = { lon: lon - 0.006, lat: lat + 0.001, facility: true },
      to = { lon: lon + 0.003, lat: lat + 0.001, facility: true };
    const sites = parkingCandidates(index, from, to);
    const targets = sites.map((v) => routeLocation(v.point));
    const a = routeEstimates(car, from, targets, true, false, false);
    const b = routeEstimates(walk, to, targets, false, true, false);
    const r = rankParks(sites, a, b, 30, 80);
    const selected = r.find(
      (t) => t.site.point.lon === lon && t.site.point.lat === lat,
    );
    assert.ok(selected);
    assert.equal(Math.round(selected.car.length), driven);
    assert.equal(Math.round(selected.walk.length), foot);
    const point = routeLocation(selected.site.point);
    assert.equal(selected.car.length, car.route(from, point).length);
    assert.equal(selected.walk.length, walk.route(point, to).length);
    assert.equal(
      selected.total,
      Math.ceil(driven / 500) + Math.ceil(foot / 80),
    );
  }
});
test("Exclude unreachable and misleading comparisons, sort large gaps behind reliable ones", () => {
  const good = { restricted: false },
    bad = { restricted: true };
  const leg = (length, gap = 0) => ({ length, gaps: [0, gap] });
  const r = rankParks(
    [good, good, good, bad, good, good, good, good, good],
    [
      leg(1800),
      leg(2400),
      leg(200, 26),
      leg(300),
      null,
      leg(0),
      leg(100, 50),
      leg(1600, 101),
      leg(450),
    ],
    [
      leg(91),
      leg(79),
      leg(29),
      leg(300),
      leg(100),
      leg(500),
      leg(100),
      leg(600),
      null,
    ],
    30,
    80,
  );
  assert.equal(r.length, 3);
  assert.deepEqual(
    orderParks(r, true).map((x) => x.walk.length),
    [79, 91, 29],
  );
  assert.equal(orderParks(r, false).at(-1).important, true);
  assert.equal(rankParks([good], [], [leg(2)], 30, 80).length, 0);
  assert.equal(rankParks([good], [leg(20)], [leg(10)], 0, 80).length, 0);
});

test("Exact landmarks can centre parking results across islands, never a prefix, a bus stop or two unrelated branches", () => {
  const query = parkingQuery("沖縄県庁の周辺 駐車場");
  const prefecture = { ...center, kind: "公共施設", name: "沖縄県庁" };
  assert.equal(parkAnchor(query, [prefecture]), prefecture);
  assert.equal(
    parkAnchor(query, [{ ...prefecture, kind: "バス停" }]),
    undefined,
  );
  assert.equal(
    parkAnchor(query, [{ ...prefecture, name: "沖縄県庁内郵便局" }]),
    undefined,
  );
  assert.equal(
    parkAnchor(query, [prefecture, { ...prefecture, lon: 127.2 }]),
    undefined,
  );
  const near = findParks(index, query, center, prefecture);
  assert.match(near.note, /提携は未確認/);
  assert.match(near.places[0].name, /県民広場/);
  const beach = {
    name: "砂山ビーチ",
    kind: "ビーチ",
    lon: 125.2813,
    lat: 24.8398,
  };
  const remote = findParks(
    index,
    parkingQuery("砂山ビーチ 駐車場"),
    center,
    beach,
  );
  assert.ok(remote.places.length > 0);
  assert.ok(remote.places.every((p) => areaOf(p) === 2));
  assert.ok(
    find("石垣市 駐車場").some((p) =>
      /「米原のヤエヤマヤシ群落」付近/.test(p.name),
    ),
  );
  assert.equal(osm.filter((p) => p[16]).length, 127);
  assert.equal(osm.filter((p) => p[16] && !p[1]).length, 100);
});
