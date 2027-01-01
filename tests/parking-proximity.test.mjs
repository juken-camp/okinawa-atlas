import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { findParkingAround, parkingAroundQuery } from "../around-search.ts";
import { findPlaces, mapCentre, prepareSearch, setCenter } from "../explore.ts";
import { loadDistricts } from "../locality.ts";
import { areaOf } from "../map-state.ts";
import { explicitFocus, focusOptions } from "../near-control.ts";
import { attachPlaces, searchGuide } from "../place-library.ts";
import { loadParks } from "../parking-search.ts";
import { separation } from "../commute.ts";
import { searchAt } from "../place-search.ts";

test("駐車場の周辺指定は完全な分類だけ。市町村・駐車場名・出入口の検索を優先", () => {
  for (const [q, name] of [
    ["近くの駐車場", ""],
    ["この辺の駐車場", ""],
    ["このへんにある駐車場", ""],
    ["この辺りのパーキング", ""],
    ["目的地周辺の駐車場", "目的地"],
    ["沖縄ホテル近くの駐車場", "沖縄ホテル"],
    ["この周辺にあるパーキング", ""],
    ["駐車場 付近", ""],
    ["nearby parking", ""],
    ["駐車場 near me", ""],
    ["石垣港の近くの無料駐車場", "石垣港"],
    ["車いす用駐車場 around OKA", "OKA"],
    ["car parks near Naha Airport", "Naha Airport"],
    ["那覇市泉崎１丁目１番１号 周辺の駐車場", "那覇市泉崎1丁目1番1号"],
  ]) assert.equal(parkingAroundQuery(q)?.name, name, q);
  assert.equal(parkingAroundQuery("沖縄県庁付近の２４時間 駐車場").parking.allDay, true);
  assert.equal(parkingAroundQuery("近くの無料 駐車場").parking.free, true);
  for (const q of [
    "駐車場", "那覇市周辺 駐車場", "宮古島市 駐車場", "丸隆そば駐車場の近く",
    "Takedive駐車場", "那覇空港 駐車場 P1", "那覇空港周辺 駐車場 入口",
    "沖縄県庁近くのコンビニの駐車場", "沖縄県庁近くのコンビニ",
  ]) assert.equal(parkingAroundQuery(q), undefined, q);
});

test("両端が同名で種類が違う場合だけ補足。周辺切替と明示指定のラベルは同じ", () => {
  const hotel = { name: "沖縄ホテル", kind: "宿泊", lat: 26.21825, lon: 127.70023 };
  const rack = { ...hotel, kind: "レンタサイクル", lat: 26.21792, lon: 127.70007 };
  const pair = [hotel, rack];
  const { choices } = focusOptions(pair, 1);
  assert.deepEqual(choices.map(c => c.title), ["沖縄ホテル　宿泊", "沖縄ホテル　レンタサイクル"]);
  for (const item of choices) {
    const fixed = explicitFocus(item.side, pair);
    assert.equal(fixed.label, item.label);
    assert.equal(fixed.point, pair[item.index]);
  }
  const distinct = [hotel, { ...rack, name: "別の地点" }];
  assert.deepEqual(focusOptions(distinct, 0).choices.map(c => c.title), ["沖縄ホテル", "別の地点"]);
});

test("明示した出発地と目的地は同一座標でも区別。施設名の一部をキーワードにしない", () => {
  const point = { name: "自宅", lon: 127.64, lat: 26.2, kind: "自宅" };
  const same = { ...point, name: "集合場所", kind: "ピン" };
  const ends = [point, same];
  assert.equal(explicitFocus("出発地", ends).point, point);
  assert.equal(explicitFocus("目的地", ends).point, same);
  assert.equal(explicitFocus("到着地点", [point, undefined]).point, undefined);
  assert.equal(explicitFocus("目的地ホテル", ends), undefined);
  assert.equal(explicitFocus("地図の中心公園", ends), undefined);
});

test("駐車場の中心を選択。照合した地点・番地・地図、条件解除と市内検索は別操作", async t => {
  const old = { window: globalThis.window, document: globalThis.document };
  const map = mapCentre();
  const files = [];
  globalThis.window = { setTimeout, clearTimeout };
  globalThis.document = {
    createElement: () => ({
      children: [],
      append(...items) { this.children.push(...items); },
      setAttribute(k, v) { this[k] = v; },
      remove() { this.isConnected = false; },
    }),
  };
  t.after(() => {
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
    setCenter(map.lon, map.lat);
  });
  t.mock.method(globalThis, "fetch", async file => {
    assert.match(file, /^\.\/(?:addresses\/)?[a-z0-9-]+\.bin$/);
    files.push(file);
    return new Response(readFileSync("public/" + file));
  });
  await loadDistricts();
  assert.equal(await prepareSearch(() => {}), false);

  function picker(ref, ends, changing = 1) {
    const caption = {};
    const example = {
      dataset: { query: "近くの駐車場" }, matches: () => true,
      textContent: "近くの駐車場 出発地 半径2 km",
    };
    const dialog = {
      // afterPress queues the repaint on the containing dialog.
      isConnected: true,
      addEventListener() {},
      querySelector(sel) {
        if (sel === ".search-guide") return { querySelectorAll: () => [example] };
        if (sel === ".search-guide .parking-anchor") return caption;
      },
    };
    const input = {
      value: "", isConnected: true, closest() { return dialog; }, addEventListener() {}, focus() {},
      dispatchEvent(e) { assert.equal(e.type, "input"); this.oninput(); },
    };
    let group, button, last;
    const status = {
      before(el) { group = el; },
      after(el) { button = el; el.isConnected = true; },
    };
    t.after(() => { dialog.isConnected = input.isConnected = false; });
    attachPlaces(input, []);
    searchAt(input, ref, true, (places, note) => {
      last = { q: input.value, places, note };
    }, ends && { ends, changing, status });
    const wait = async () => {
      const until = Date.now() + 30000;
      while (last?.q !== input.value || /確認中|読み込み中/.test(last.note)) {
        assert.ok(Date.now() < until, input.value);
        await delay(5);
      }
      return { ...last, group, action: button?.isConnected ? button : undefined };
    };
    return {
      caption,
      async nearby() { example.onclick(); return wait(); },
      async type(q) { input.value = q; input.oninput(); return wait(); },
      async switchTo(i) { group.children[i].onclick(); return wait(); },
      async accept() { button.onclick({ detail: 1 }); return wait(); },
      wait,
    };
  }

  const [airport] = findPlaces("那覇空港");
  const [miyako] = findPlaces("宮古空港");
  const ends = Object.freeze([airport, miyako]);
  const pick = picker(airport, ends);
  assert.ok(!files.some(f => f.includes("parking")));
  const partial = findParkingAround(
    parkingAroundQuery("宮古空港周辺の駐車場"), airport, { points: [] },
    { sites: [], partial: true }, false,
  );
  assert.equal(partial.places.length, 0);
  assert.match(partial.note, /取得できません/);
  assert.equal(partial.next, undefined);

  for (const text of ["那覇市泉崎1-1-1", "首里城周辺 カフェ", 'data-query="近くの駐車場"'])
    assert.ok(searchGuide.includes(text));
  assert.equal(pick.caption.textContent, "出発地「那覇空港」");
  const first = await pick.nearby();
  assert.equal(first.q, "近くの駐車場");
  assert.equal(first.group.hidden, false);
  assert.match(first.note, /出発地「那覇空港」の半径2 km.*直線/);
  const index = await loadParks();
  const around = (places, at) => {
    const eligible = index.sites.filter(s => !s.restricted &&
      areaOf(s.point) === areaOf(at) && separation(s.point, at) <= 2000);
    assert.equal(places.length, Math.min(24, eligible.length));
    for (const [i, p] of places.entries()) {
      assert.ok(eligible.some(s => s.point.lat === p.lat && s.point.lon === p.lon &&
        s.point.name === p.name && p.amenity.startsWith(s.point.amenity)), p.name + " / " + at.name);
      if (i) assert.ok(separation(places[i - 1], at) <= separation(p, at));
    }
  };
  around(first.places, airport);
  assert.ok(first.places.some(p => p.carExit));
  const second = await pick.switchTo(1);
  around(second.places, miyako);
  assert.equal(second.places.length, 0);
  assert.match(second.note, /目的地「宮古空港」.*記録がありません/);
  assert.match(second.action.textContent, /宮古島市全域/);
  const named = await pick.type("parking near OKA");
  assert.ok(named.group.hidden);
  around(named.places, airport);
  assert.match(named.note, /^那覇空港の半径/);
  assert.equal(second.action.isConnected, false);
  second.action.onclick({ detail: 1 });
  assert.equal((await pick.wait()).q, "parking near OKA");

  await pick.type("");
  assert.equal(pick.caption.textContent, "目的地「宮古空港」");
  assert.match((await pick.nearby()).note, /目的地「宮古空港」/);
  const wider = await pick.accept();
  assert.equal(wider.q, "宮古島市 駐車場");
  assert.match(wider.note, /宮古島市全域.*距離の上限はありません/);
  assert.ok(wider.group.hidden && wider.places.length);
  assert.ok(wider.places.every(p => p.vicinity.startsWith("宮古島市 ")));
  assert.doesNotMatch(wider.note, /半径|周辺/);
  assert.match(wider.note, /目的地「宮古空港」からの直線距離/);
  assert.equal(wider.places[0].name, "平良字荷川取の駐車場");
  // Manually typing the same words is an ordinary city search.
  const manual = await pick.type(wider.q);
  assert.doesNotMatch(manual.note, /目的地|宮古空港/);
  assert.equal(manual.places[0].name, "城辺字保良の駐車場");
  const none = await pick.type("新石垣空港周辺の駐車場");
  assert.equal(none.places.length, 0);
  assert.match(none.action.textContent, /石垣市全域/);
  const island = await pick.accept();
  assert.equal(island.q, "石垣市 駐車場");
  assert.match(island.note, /新石垣空港からの直線距離.*石垣市全域.*距離の上限はありません/);
  assert.equal(island.places[0].name, "字大浜の駐車場");
  assert.equal(island.places.length, 9);
  assert.ok(island.places.every(p => p.vicinity.startsWith("石垣市 ")));
  assert.equal((await pick.type(island.q)).places[0].name, "字桴海の駐車場");
  const free = await pick.type("那覇空港近くの無料駐車場");
  assert.equal(free.places.length, 0);
  assert.match(free.action.textContent, /条件を外し/);
  const cleared = await pick.accept();
  assert.ok(cleared.group.hidden);
  around(cleared.places, airport);
  assert.match((await pick.type("近くのコンビニ")).note, /目的地「宮古空港」/);
  assert.deepEqual(ends, [airport, miyako]);
  assert.match((await picker(miyako, ends, 0).type("近くの駐車場")).note, /目的地「宮古空港」/);

  const all = await pick.type("駐車場");
  assert.equal(all.places.length, 24);
  assert.ok(all.group.hidden);
  assert.doesNotMatch(all.note, /半径/);
  assert.match((await pick.type("那覇空港 駐車場 P1")).places[0].name, /那覇空港P1/);
  // A written location must override an earlier switch, keep that
  // switch untouched and work the same after reversing the trip.
  const [hotel] = findPlaces("那覇ビーチサイドホテル");
  const [other] = findPlaces("先島ビジネスホテル");
  const [centre] = findPlaces("下地島空港");
  setCenter(centre.lon, centre.lat);
  for (const [from, to] of [[airport, hotel], [hotel, airport]]) {
    const path = Object.freeze([from, to]);
    const trip = picker(from, path);
    const here = await trip.type("この辺の駐車場");
    assert.equal(here.group.hidden, false);
    around(here.places, from);
    around((await trip.switchTo(1)).places, to);
    for (const [name, point] of [
      ["出発地", from], ["目的地", to], ["地図の中心", centre], ["先島ビジネスホテル", other],
    ]) {
      const rows = await trip.type(name + "近くの駐車場");
      assert.equal(rows.group.hidden, true, name);
      around(rows.places, point);
      assert.ok(rows.note.includes(name));
    }
    const ambiguous = await trip.type("アパホテル近くの駐車場");
    assert.deepEqual(ambiguous.places, []);
    assert.equal(ambiguous.action, undefined);
    assert.ok((await trip.type("出発地付近のコンビニ")).note.includes(from.name));
    assert.ok((await trip.type("目的地の近くのトイレ")).note.includes(to.name));
    assert.match((await trip.type("マップの中心周辺のコンビニ")).note, /^地図の中心/);
    const airportEnd = from === airport ? "出発地" : "目的地";
    await trip.type(airportEnd + "の周辺 無料駐車場");
    const retry = await trip.accept();
    assert.ok(retry.group.hidden && retry.note.includes(airportEnd));
    around(retry.places, airport);
    around((await trip.type("このあたりの駐車場")).places, to);
  }
  const missing = picker(airport, [airport, undefined]);
  for (const q of ["目的地周辺の駐車場", "到着地近くのカフェ"]) {
    const empty = await missing.type(q);
    assert.match(empty.note, /目的地が未設定/);
    assert.equal(empty.places.length, 0);
    assert.equal(empty.action, undefined);
  }

  const unscoped = picker(miyako);
  assert.match((await unscoped.type("近くの駐車場")).note, /宮古島市 駐車場/);
  setCenter(airport.lon, airport.lat);
  const mapPicker = picker(undefined, [undefined, undefined]);
  assert.equal(mapPicker.caption.textContent, "地図の中心");
  const mapResult = await mapPicker.nearby();
  assert.match(mapResult.note, /^地図の中心/);
  around(mapResult.places, airport);
  for (const name of ["那覇市泉崎1丁目1番1号", "〒900-0021 那覇市泉崎1-1-1",
    "石垣市字真栄里672", "26.20629,127.65117", "ダブルツリーbyヒルトン那覇",
    "美浜アメリカンビレッジ", "石垣港", "那覇バスターミナル", "Shuri Castle",
    "マックスバリュ牧志店 那覇市牧志2-10-1"]) {
    const [origin] = (await pick.type(name)).places;
    assert.ok(origin, name);
    const nearby = await pick.type(name + "の周辺 駐車場");
    assert.match(nearby.note, /半径2 km/, name);
    assert.ok(nearby.group.hidden && nearby.places.length, name);
    around(nearby.places, origin);
  }
  for (const name of ["那覇県庁", "ローソン", "那覇市泉崎1丁目", "那覇市泉崎1-1-99999",
    "トヨタレンタカー那覇空港店", "マックスバリュ牧志店 那覇市牧志2-10-2", "35.6812,139.7671"]) {
    const invalid = await pick.type(name + "周辺の駐車場");
    assert.deepEqual(invalid.places, [], name);
    assert.equal(invalid.action, undefined, name);
    assert.doesNotMatch(invalid.note, /半径|全域/, name);
  }
});
