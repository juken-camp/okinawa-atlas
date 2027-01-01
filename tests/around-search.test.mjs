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
  uniquePlace,
  walkingPoint,
} from "../explore.ts";
import { formerOffice, reviewedDestination } from "../destination-names.ts";
import { aroundQuery, findAround } from "../around-search.ts";
import { searchAt } from "../place-search.ts";
import { meetingPlace } from "../meeting.ts";
import { Network } from "../foot.ts";
import { loadDistricts } from "../locality.ts";
import { areaOf } from "../map-state.ts";
import { routeEstimates } from "../nearby.ts";
import { focusOptions } from "../near-control.ts";

test("周辺検索の初期位置は編集しない側。名称の重複や座標の一致を区別する", () => {
  const from = { name: "受付", kind: "待ち合わせ", lon: 127.641, lat: 26.206 };
  const to = { ...from, lon: 127.681 };
  assert.deepEqual(focusOptions([undefined, undefined], 1).choices, []);
  const ends = [from, to];
  for (const changing of [0, 1]) {
    const options = focusOptions(ends, changing);
    assert.equal(options.selected.point, ends[1-changing]);
    assert.equal(options.choices.length, 2);
    assert.deepEqual(options.choices.map(o=>o.label), ["出発地「受付」","目的地「受付」"]);
    assert.equal(focusOptions([from,undefined], changing).selected.point, from);
    assert.equal(focusOptions([undefined,to], changing).selected.point, to);
    assert.equal(focusOptions([from,{...from, name:"自宅"}], changing).choices.length, 1);
  }
});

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

test("宮古島市の旧庁舎に一致する2件だけを検索から除外する", () => {
  const p = {
    name: "宮古島市役所",
    kind: "公共施設",
    lon: 125.28115,
    lat: 24.80549,
  };
  assert.ok(formerOffice(p));
  assert.ok(formerOffice({ ...p, lat: 24.805486 }));
  for (const change of [
    { name: "宮古島市役所下地支所" },
    { kind: "バス停" },
    { kind: "レンタサイクル" },
    { lon: p.lon + 0.00001 },
    { lat: p.lat - 0.00001 },
  ])
    assert.ok(!formerOffice({ ...p, ...change }));
  assert.equal(reviewedDestination(p), undefined);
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
    "旧宮古島市役所の近くのトイレ",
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
  await t.test(
    "同名の停留所・自転車を残して市町村の庁舎を検索と周辺の基準にする",
    async () => {
      for (const [name, lon, lat, kind] of [
        ["宮古島市役所", 125.29471, 24.78999, "バス停"],
        ["浦添市役所", 127.72178, 26.24577, "レンタサイクル"],
        ["糸満市役所", 127.66581, 26.12354, "バス停"],
        ["豊見城市役所", 127.68123, 26.17713, "レンタサイクル"],
        ["南城市役所", 127.77066, 26.16319, "レンタサイクル"],
        ["今帰仁村役場", 127.97292, 26.68279, "バス停"],
        ["読谷村役場", 127.74457, 26.3962, "バス停"],
        ["北谷町役場", 127.76382, 26.32012, "バス停"],
        ["西原町役場", 127.75881, 26.22276, "レンタサイクル"],
      ]) {
        const matches = findPlaces(name, ishigaki);
        const other = matches.find((p) => p.kind === kind && p.name === name);
        assert.ok(other, name);
        const [office] = findPlaces(name, other);
        assert.equal(office.kind, "公共施設", name);
        assert.deepEqual([office.lon, office.lat], [lon, lat], name);
        assert.equal(uniquePlace(name), office);
        assert.equal(reviewedDestination(other), undefined);
        assert.equal(
          findPlaces(name + " " + kind, office)[0]?.kind,
          kind,
          name,
        );
      }
      const old = {
        name: "保存地点",
        kind: "地点",
        lon: 125.28115,
        lat: 24.80549,
      };
      const atOld = open(old);
      const office = uniquePlace("宮古島市役所");
      for (const name of [
        "宮古島市役所",
        "宮古島市役所 総合庁舎",
        "宮古島市総合庁舎",
        "みやこじましやくしょ",
        "Miyakojima City Office",
        "Miyakojima City Hall",
      ]) {
        const { places } = await atOld.query(name);
        assert.equal(places[0], office, name);
        assert.ok(!places.some(formerOffice), name);
      }
      assert.ok(routeLocation(office).approximateArrival);
      assert.equal(
        (await query("宮古島市役所 レンタサイクル")).places[0]?.kind,
        "レンタサイクル",
      );
      assert.equal(
        (await query("宮古島市役所上野支所")).places[0]?.name,
        "宮古島市役所上野支所",
      );
      const parcel = (await query("宮古島市平良字西里186")).places[0];
      assert.equal(parcel.kind, "地番");
      assert.ok(distance(parcel, old) < 15);
      const stops = await atOld.query("宮古島市総合庁舎 周辺 バス停");
      within(stops, office, "バス停");
      const wc = await atOld.query("宮古島市役所の近くのトイレ");
      assert.match(wc.note, /宮古島市役所.*代表点.*半径800m/);
      if (wc.places.length) within(wc, office, "トイレ");
      else assert.match(wc.note, /該当する登録地点はありません/);
    },
  );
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
