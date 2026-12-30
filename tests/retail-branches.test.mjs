import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { findPlaces, placeDistrict, points, prepareSearch, routeLocation, sourceLandmark, walkingPoint } from "../explore.ts";
import { loadDistricts } from "../locality.ts";
import { meetingOffer, meetingPlace } from "../meeting.ts";
import { parentPlace } from "../passenger-access.ts";
import { bookmarked } from "../place-book.ts";
import { searchAt } from "../place-search.ts";

const shops = [
  ["イオン那覇店", "イオン", 127.66579, 26.19694, "那覇市 金城五丁目", "イオン 那覇店", "イオンナハテン", "AEON Naha", "AEON Naha Shopping Center"],
  ["イオン名護店", "イオン", 127.98475, 26.60984, "名護市 字名護", "いおんなごてん", "AEON Nago", "AEON Nago Shopping Center"],
  ["イオンスタイルてだこ浦西駅前", "イオンスタイル", 127.74106, 26.24314, "浦添市 前田三丁目", "イオンスタイルテダコウラニシエキマエ", "AEON Style Tedako Uranishi"],
  ["マックスバリュ牧志店", "マックスバリュ", 127.69082, 26.21878, "那覇市 牧志二丁目", "まっくすばりゅまきしてん", "MaxValu Makishi"],
  ["マックスバリュ若狭店", "マックスバリュ", 127.67362, 26.22104, "那覇市 若狭一丁目", "まっくすばりゅわかさてん", "MaxValu Wakasa"],
  ["ユニオン津嘉山店", "ユニオン", 127.71396, 26.1929, "南風原町 字津嘉山", "ユニオンツカザンテン", "フレッシュプラザ ユニオン津嘉山店", "Union Tsukazan Store"],
  ["サンエー石嶺店", "サンエー", 127.72833, 26.23346, "那覇市 首里石嶺町三丁目", "さんえーいしみねてん", "サンエーＶ２１食品館 石嶺店", "V21食品館 石嶺店"],
];

test("支店の完全名があっても辞書の読込前に座標を補わない", async () => {
  const { findPlaces: cold } = await import("../explore.ts?beforeRetail");
  for (const [name, , , , , ...aliases] of shops)
    for (const text of [name, ...aliases]) assert.deepEqual(cold(text), [], text);
});

test("既存のスーパーを支店名で探す。駅、別店舗、テナントや番地を置き換えない", async t => {
  const old = globalThis.window;
  globalThis.window = { setTimeout: (fn, ms) => setTimeout(fn, ms === 145 ? 1 : ms), clearTimeout };
  t.after(() => {
    if (old === undefined) delete globalThis.window;
    else globalThis.window = old;
  });
  const requests = [];
  t.mock.method(globalThis, "fetch", async path => {
    requests.push(path);
    assert.match(path, /^\.\/(?:addresses\/)?[a-z0-9-]+\.bin$/);
    return new Response(readFileSync("public/" + path));
  });
  await loadDistricts();
  assert.equal(await prepareSearch(() => {}), false);
  const isg = meetingPlace("a04"), oka = meetingPlace("a01");
  const start = requests.length;
  for (const [name, chain, lon, lat, zone, ...aliases] of shops) {
    const records = points.filter(p => p.name === chain && p.kind === "スーパー" && p.lon === lon && p.lat === lat);
    assert.equal(records.length, 1, name);
    const [record] = records;
    const before = { ...record };
    assert.equal(placeDistrict(record), zone);
    for (const text of [name, ...aliases]) {
      const found = findPlaces(text, isg);
      const [p] = found;
      assert.equal(p?.name, name, text);
      assert.equal(p.kind, "スーパー", text);
      assert.equal(placeDistrict(p), zone);
      assert.deepEqual(routeLocation(p), routeLocation(record));
      assert.match(p.amenity, /店舗の代表点/);
      assert.equal(p.byAddress, undefined);
      assert.equal(sourceLandmark(p), undefined);
      assert.equal(parentPlace(p), undefined);
      assert.equal(walkingPoint(p), p);
      assert.equal(meetingOffer({ origin: isg, destination: p, mode: "walk" }), undefined);
      assert.equal(found.filter(q => q.lon === lon && q.lat === lat).length, 1);
    }
    assert.deepEqual(record, before);
    assert.ok(findPlaces(chain, record).includes(record));
  }
  assert.equal(requests.length, start);
  const local = q => findPlaces(q, oka);
  const [store, cafe] = local("イオン那覇店");
  assert.match(store.amenity, /小禄駅2階の連絡通路/);
  assert.equal(cafe.kind, "カフェ");
  assert.equal(local(cafe.name)[0], cafe);
  assert.equal(local("ダイソーイオン名護店")[0].name, "ダイソーイオン名護店");
  assert.equal(local("イオンスタイルてだこ浦西駅前")[1].kind, "バス停");
  assert.equal(local("イオンスタイルてだこ浦西駅前 バス停")[0].kind, "バス停");
  assert.equal(local("マックスバリュ 牧志店 レンタサイクル")[0].kind, "レンタサイクル");
  assert.equal(local("小禄駅")[0], meetingPlace("r03"));
  assert.equal(parentPlace(local("小禄駅 出入口")[0]), "小禄駅");
  assert.equal(local("てだこ浦西駅")[0], meetingPlace("r19"));
  assert.equal(local("イオンライカム")[0], meetingPlace("s02"));
  assert.equal(local("イオン南風原SC")[0], meetingPlace("s20"));
  const [union, lot] = local("ユニオン津嘉山店");
  assert.equal(lot.kind, "駐車場");
  assert.equal(local("ユニオン津嘉山店駐車場")[0], lot);
  assert.notDeepEqual([union.lon, union.lat], [lot.lon, lot.lat]);
  assert.equal(local("ユニオン宮里店 バス停")[0].kind, "バス停");
  const [sana, tenant] = local("サンエー石嶺店");
  assert.match(sana.amenity, /V21食品館/);
  assert.equal(tenant.name, "丸三 サンエー石嶺店");
  assert.equal(local(tenant.name)[0], tenant);
  assert.equal(local("石嶺駅")[0], meetingPlace("r16"));
  const pin = bookmarked({ point: { name: "地図で指定", kind: "ピン", lon: store.lon, lat: store.lat }, alias: store.name });
  assert.equal(pin.name, store.name);
  assert.equal(pin.amenity, undefined);
  assert.equal(routeLocation(pin).facility, false);

  const input = { isConnected: true, value: "", addEventListener() {}, closest() {}, focus() {} };
  let last;
  searchAt(input, isg, true, (places, note) => { last = { places, note, text: input.value }; });
  const search = async text => {
    const until = Date.now() + 30000;
    input.value = text;
    input.oninput();
    while (last?.text !== text || /確認中|読み込み中/.test(last.note)) {
      assert.ok(Date.now() < until, text);
      await delay(3);
    }
    return last;
  };
  for (const [name, texts] of [
    ["イオン那覇店", ["那覇市金城5-10-2", "〒901-0155 沖縄県那覇市金城５丁目１０番２号", "5-10-2 Kanagusuku, Naha City, Okinawa"]],
    ["イオンスタイルてだこ浦西駅前", ["浦添市前田3丁目19-40", "〒901-2102 浦添市前田3-19-40", "3-19-40 Maeda, Urasoe City, Okinawa"]],
  ]) {
    for (const text of texts) {
      const { places, note } = await search(text);
      assert.deepEqual(places[0], { ...local(name)[0], byAddress: true }, text);
      assert.match(note, /番地.*未収録.*代表点/);
      assert.equal(places.filter(p => p.byAddress).length, 1);
    }
  }
  for (const text of ["那覇市金城5-10-3", "那覇市金城4-10-2", "〒901-2102 那覇市金城5-10-2", "浦添市前田3-19-41", "那覇市金城5-10-2-1"]) {
    assert.ok(!(await search(text)).places.some(p => p.byAddress), text);
  }
  for (const [text, kind] of [["名護市字名護4472", "地番"], ["那覇市牧志2-10-1", "住居表示"], ["那覇市若狭1-19-1", "住居表示"]]) {
    assert.equal((await search(text)).places[0]?.kind, kind, text);
  }
  assert.ok((await search("那覇高校")).places[0]?.school != null);
  assert.equal((await search("小禄駅")).places[0], meetingPlace("r03"));
  assert.equal((await search("イオン那覇店")).places[0].name, store.name);
  assert.deepEqual((await search("ユニオン津嘉山店")).places[0], union);
  assert.equal((await search("ユニオン津嘉山店駐車場")).places[0], lot);
  assert.deepEqual((await search("Ｖ２１食品館 石嶺店")).places[0], sana);
  assert.equal((await search("丸三 サンエー石嶺店")).places[0], tenant);
  for (const q of ["南風原町字津嘉山1324", "那覇市首里石嶺町3丁目4-1"]) {
    const [address] = (await search(q)).places;
    assert.equal(address.kind, "地番");
    assert.equal(address.byAddress, undefined);
  }
  input.isConnected = false;
});
