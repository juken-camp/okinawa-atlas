import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { gunzipSync } from "node:zlib";
import {
  distance,
  findPlaces,
  mapCentre,
  prepareSearch,
  routeLocation,
  setCenter,
  sourceLandmark,
  walkingPoint,
} from "../explore.ts";
import { aroundQuery, findAround } from "../around-search.ts";
import { searchAt } from "../place-search.ts";
import { meetingPlace } from "../meeting.ts";
import { Network } from "../foot.ts";
import { loadDistricts } from "../locality.ts";
import { areaOf } from "../map-state.ts";
import { routeEstimates } from "../nearby.ts";

test("明示した周辺の分類と設備条件のみ解釈。地域・駐車場・住所とは別", () => {
  for (const [q, name, kind] of [
    ["近くのコンビニ", "", "コンビニ"],
    ["この近くにあるカフェ", "", "カフェ"],
    ["ここの周辺のコンビニ", "", "コンビニ"],
    ["トイレ 周辺", "", "トイレ"],
    ["首里城の 近くの薬局", "首里城", "薬局"],
    ["沖縄県庁周辺 ＡＴＭ", "沖縄県庁", "ATM"],
    ["cafés near Naha Airport", "Naha Airport", "カフェ"],
    ["bus stops near Naha Airport", "Naha Airport", "バス停"],
    ["nearby convenience stores", "", "コンビニ"],
    ["飲食店 near me", "", "飲食店"],
  ]) {
    const result = aroundQuery(q);
    assert.equal(result?.name, name, q);
    assert.equal(result?.kind, kind, q);
  }
  assert.equal(aroundQuery("県庁周辺 車椅子対応トイレ").service.flags, 1);
  for (const q of [
    "那覇市泉崎1-1-1",
    "那覇市周辺 トイレ",
    "沖縄県庁",
    "那覇空港駅",
    "イオン名護店",
    "県庁前駅 トイレ",
    "那覇空港 付近の駐車場",
    "丸隆そば駐車場の近く",
    "那覇高校",
    "沖縄県庁近くのコンビニの駐車場",
    "ホテル コレクティブ",
    "首里城の近くのカフェテリアA",
  ])
    assert.equal(aroundQuery(q), undefined, q);
});

test("学校・経路・ドライブの共通検索で近くの施設を絞り、そのまま実経路で比較", async (t) => {
  const old = globalThis.window,
    map = mapCentre(),
    requested = [];
  let asked = 0;
  const navigator = {
    get geolocation() {
      asked++;
      throw Error("位置情報は不要です");
    },
  };
  globalThis.window = { setTimeout, clearTimeout, navigator };
  if (Object.getOwnPropertyDescriptor(globalThis, "navigator")?.get)
    t.mock.getter(globalThis, "navigator", () => navigator);
  t.after(() => {
    if (old === undefined) delete globalThis.window;
    else globalThis.window = old;
    setCenter(map.lon, map.lat);
  });
  t.mock.method(globalThis, "fetch", async (path) => {
    requested.push(path);
    return new Response(readFileSync("public/" + path));
  });
  await loadDistricts();
  assert.equal(await prepareSearch(() => {}), false);
  function open(ref, campuses = false) {
    const input = {
      isConnected: true,
      value: "",
      addEventListener() {},
      closest() {},
      focus() {},
    };
    let last;
    t.after(() => {
      input.isConnected = false;
    });
    searchAt(input, ref, campuses, (places, note) => {
      last = { q: input.value, places, note };
    });
    const type = (q) => {
      input.value = q;
      input.oninput();
    };
    const query = async (q) => {
      const until = Date.now() + 30000;
      type(q);
      while (last?.q !== q || /確認中|読み込み中/.test(last.note)) {
        assert.ok(Date.now() < until, q);
        await delay(3);
      }
      return last;
    };
    return { query, type, state: () => last };
  }
  function within(found, at, kind) {
    assert.match(found.note, /半径800m（直線）/, found.q);
    assert.ok(found.places.length > 0 && found.places.length <= 24, found.q);
    for (const p of found.places) {
      assert.equal(p.kind, kind, found.q);
      assert.equal(areaOf(p), areaOf(at), found.q);
      assert.ok(distance(p, at) <= 800, found.q);
    }
  }
  const ishigaki = meetingPlace("a04");
  const { query, type, state } = open(ishigaki, true);
  const naha = findPlaces("那覇空港")[0],
    kume = findPlaces("久米島空港")[0];
  setCenter(naha.lon, naha.lat);
  const mapSearch = open();
  const nearest = await mapSearch.query("近くのコンビニ");
  within(nearest, naha, "コンビニ");
  assert.match(nearest.note, /地図の中心/);
  assert.deepEqual(
    (await query("那覇空港の近くのコンビニ")).places,
    nearest.places,
  );
  const fixed = await open(kume).query("近くの自販機");
  within(fixed, kume, "自販機");
  assert.match(fixed.note, /選択地点/);
  for (const [q, anchor, kind] of [
    ["cafe near Naha Airport", "那覇空港", "カフェ"],
    ["ホテルコレクティブ周辺のコンビニ", "ホテルコレクティブ", "コンビニ"],
    ["イオン名護店付近のコンビニ", "イオン名護店", "コンビニ"],
    ["石垣港離島ターミナル 付近の薬局", "石垣港離島ターミナル", "薬局"],
    ["bus stops near Miyako Airport", "宮古空港", "バス停"],
    ["久米島空港 周辺 トイレ", "久米島空港", "トイレ"],
    ["那覇空港駅 周辺 自販機", "那覇空港駅", "自販機"],
    ["沖縄県庁の近くの車いす対応トイレ", "沖縄県庁", "トイレ"],
  ]) {
    const answer = await query(q);
    within(answer, findPlaces(anchor)[0], kind);
    if (q.includes("車いす"))
      assert.ok(answer.places.every((p) => p.amenity.includes("車いす対応")));
  }
  const address = (await query("那覇市泉崎1-1-1")).places[0];
  assert.equal(address.kind, "住居表示");
  within(await query("沖縄県那覇市泉崎1-1-1 周辺 薬局"), address, "薬局");
  within(
    await query("cafes near 1-1-1 Izumizaki, Naha, Okinawa"),
    address,
    "カフェ",
  );
  within(
    await query("24.33755, 124.15553 周辺 バス停"),
    { lat: 24.33755, lon: 124.15553 },
    "バス停",
  );
  const school = (await query("那覇高校")).places[0];
  assert.ok(school.school != null);
  within(await query("沖縄県立那覇高等学校付近のコンビニ"), school, "コンビニ");
  const station = (await query("那覇空港の周辺の駅")).places[0];
  assert.equal(station.name, "那覇空港駅");
  assert.equal(sourceLandmark(station)?.kind, "駅");
  assert.notEqual(walkingPoint(station), station);
  const toilets = (await query("久米島空港近くのトイレ")).places.map(
    routeLocation,
  );
  const net = new Network(
    Uint8Array.from(gunzipSync(readFileSync("public/walk-1.bin"))).buffer,
    "walk",
  );
  const start = routeLocation(kume);
  const values = routeEstimates(net, start, toilets, false, false, false);
  assert.ok(values.some(Boolean));
  for (const [i, value] of values.entries()) {
    const route = net.route(start, toilets[i]);
    assert.equal(value?.length, route?.length);
    assert.deepEqual(value?.gaps, route?.gaps);
  }
  for (const q of [
    "ふれあい公園近くの薬局",
    "宮古島市役所の近くのトイレ",
    "ファミリーマート付近のATM",
    "未収録の施設 周辺 トイレ",
    "私立那覇高校 周辺 カフェ",
    "那覇市泉崎1-1 周辺 カフェ",
    "那覇市泉崎1-9999-9999 周辺 トイレ",
  ]) {
    const answer = await query(q);
    assert.deepEqual(answer.places, [], q);
    assert.match(answer.note, /特定できません/, q);
  }
  const empty = await query("近くの自販機");
  assert.deepEqual(empty.places, []);
  assert.match(empty.note, /半径800m/);
  for (const [city, lon, lat] of [
    ["久米島町", 126.75034, 26.34362],
    ["豊見城市", 127.66192, 26.15768],
  ]) {
    const found = await query(city + " ふれあい公園 周辺 薬局");
    within(found, {lon, lat}, "薬局");
    assert.ok(found.note.includes(city));
  }
  const partial = findAround(
    aroundQuery("名護市役所 周辺 カフェ"),
    naha,
    { points: [] },
    undefined,
    true,
  );
  assert.deepEqual(partial.places, []);
  assert.match(partial.note, /読み込めず/);
  // The late completion of an address must never replace a newer query.
  type("那覇市泉崎1-1-1 周辺 カフェ");
  const direct = await query("丸隆そば駐車場");
  assert.deepEqual(direct.places, [findPlaces("丸隆そば駐車場", ishigaki)[0]]);
  assert.doesNotMatch(direct.note, /半径/);
  await delay(180);
  assert.equal(state(), direct);
  assert.equal(asked, 0);
  for (const path of requested)
    assert.match(path, /^\.\/(?:addresses\/)?[a-z0-9-]+\.bin$/);
});
