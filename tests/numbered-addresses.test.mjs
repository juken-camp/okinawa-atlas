import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { publishedFacility } from "../address-facilities.ts";
import { parseAddress } from "../address-search.ts";
import { findPlaces, prepareSearch, routeLocation, sourceLandmark } from "../explore.ts";
import { loadDistricts } from "../locality.ts";
import { meetingOffer, meetingPlace } from "../meeting.ts";
import { searchAt } from "../place-search.ts";

const mall = "イオンモール沖縄ライカム";
const sites = [
  [
    mall, "商店", undefined,
    "ライカム1", "字ライカム１番地", "北中城村ライカム1",
    "日本、〒９０１－２３０６ 沖縄県中頭郡北中城村字ライカム１番地",
    "1 Rycom Kitanakagusuku Okinawa 901-2306 Japan",
    "1 Aza Raikamu, Kitanakagusuku-son, Nakagami-gun, Okinawa-ken",
  ],
  [
    "沖縄コンベンションセンター", "会議場", "宜野湾市真志喜四丁目",
    "宜野湾市真志喜4-3-1", "宜野湾市真志喜４丁目３番１号",
    "4 Chome-3-1 Mashiki Ginowan Okinawa 901-2224",
  ],
  [
    "おきなわワールド", "テーマパーク", "南城市玉城字前川",
    "南城市玉城字前川1336", "1336 Tamagusuku Aza Maekawa Nanjo-shi Okinawa 901-0616",
  ],
  [
    "沖縄アリーナ", "観光", "沖縄市山内一丁目",
    "沖縄市山内1丁目16-1", "1-16-1 Yamauchi Okinawa City Okinawa 904-0034",
  ],
  [
    "沖縄県総合運動公園", "公園", "沖縄市比屋根五丁目",
    "沖縄市比屋根5-3-1", "5-3-1 Hiyagon Okinawa-shi",
  ],
];

test("公式住所の一部、別の郡や市町村、枝番、異なる郵便番号は施設に置換しない", () => {
  for (const text of [
    "ライカム", "ライカム2", "北中城村字ライカム1-1", "中城村字ライカム1",
    "国頭郡北中城村字ライカム1", "〒901-2306", "〒901-2305 北中城村ライカム1",
    "〒901-8000 北中城村字ライカム1", "1 Rycom Kitanakagusuku Kunigami District Okinawa",
    "1 Rycom, Nakagusuku, Okinawa", "1 Rycom Kitanakagusuku Okinawa 901-2305",
    "真志喜4-3-1", "4-3-1 Mashiki Okinawa City", "4 Chome-3-2 Mashiki Ginowan",
    "南城市玉城字前川1336-1", "沖縄市山内1丁目16", "沖縄市比屋根5-3",
    "宮古島市伊良部字佐和田1727", "石垣市字白保1960-104-1",
  ]) {
    const q = parseAddress(text);
    assert.equal(q && publishedFacility(text, q), undefined, text);
  }
});

test("公表住所の施設候補には元の代表点を使い、貼り付けた住所には共有IDを与えない", async t => {
  const old = globalThis.window;
  globalThis.window = {
    setTimeout: (fn, ms) => setTimeout(fn, ms === 145 ? 1 : ms),
    clearTimeout,
  };
  t.after(() => {
    if (old === undefined) delete globalThis.window;
    else globalThis.window = old;
  });
  const requests = [];
  t.mock.method(globalThis, "fetch", async path => {
    requests.push(path);
    return new Response(readFileSync("public/" + path));
  });
  const isg = meetingPlace("a04");
  await loadDistricts();
  assert.equal(await prepareSearch(() => {}), false);
  const input = { isConnected: true, value: "", addEventListener() {}, closest() {}, focus() {} };
  let last;
  searchAt(input, isg, true, (places, note) => { last = { places, note, text: input.value }; });
  const search = async text => {
    const until = Date.now() + 30000;
    input.value = text;
    input.oninput();
    while (last?.text !== text || /確認中|読み込み中/.test(last?.note)) {
      assert.ok(Date.now() < until, text);
      await delay(2);
    }
    return last;
  };
  for (const [name, kind, town, ...queries] of sites) {
    const expected = findPlaces(name, isg).find(p => p.name === name && p.kind === kind);
    assert.ok(expected, name);
    for (const text of queries) {
      const { places, note } = await search(text);
      const [site] = places;
      assert.deepEqual(site, { ...expected, byAddress: true }, text);
      assert.notEqual(site, expected, text);
      assert.equal(routeLocation(site).facility, true, text);
      assert.equal(routeLocation(site).approximateArrival, true, text);
      assert.equal(sourceLandmark(site), undefined, text);
      assert.equal(meetingOffer({ origin: isg, destination: site, mode: "walk" }), undefined);
      assert.match(note, /番地.*未収録.*施設の代表点/);
      if (town) assert.equal(places[1]?.name, town, text);
      assert.equal(places.filter(p => p.name === name && p.kind === kind).length, 1, text);
      if (text === "南城市玉城字前川1336")
        assert.ok(places.some(p => p.name === "ガンガラーの谷"));
    }
  }
  for (const text of ["北中城村字ライカム1-1", "〒901-2305 北中城村ライカム1", "〒901-2306"]) {
    const { places, note } = await search(text);
    assert.ok(!places.some(p => p.name === mall), text);
    assert.doesNotMatch(note, /施設の代表点/);
  }
  for (const [text, name, kind] of [
    ["那覇市泉崎1-1-1", "那覇市泉崎1丁目1番1号", "住居表示"],
    ["1960-104 Shiraho Ishigaki City", "石垣市字白保1960-104", "地番"],
    ["浦添市西洲3-1-1", "浦添市西洲3丁目1-1", "地番"],
    ["那覇市おもろまち4-4-9", "那覇市おもろまち4丁目4番9号", "住居表示"],
    ["浦添市内間3丁目26番1号", "浦添高校", "県立"],
    ["那覇空港 駐車場 P1", "那覇空港P1駐車場", "駐車場"],
    [mall + " バス停", mall, "バス停"],
  ]) {
    const { places, note } = await search(text);
    assert.deepEqual([places[0]?.name, places[0]?.kind], [name, kind], text);
    if (kind === "住居表示" || kind === "地番") {
      const { lon, lat } = places[0];
      assert.deepEqual(routeLocation(places[0]), { lon, lat, campus: false, facility: false }, text);
    }
    assert.doesNotMatch(note, /施設の代表点/);
  }
  // A delayed address response must not replace the next explicit name.
  input.value = "ライカム1";
  input.oninput();
  assert.equal(last.places.length, 0);
  assert.match(last.note, /確認中/);
  await search("泊高校");
  await delay(10);
  assert.equal(last.places[0].name, "泊高校");
  assert.equal(sourceLandmark((await search(mall)).places[0]), meetingPlace("s02"));
  input.isConnected = false;
  for (const path of requests) assert.match(path, /^\.\/(?:addresses\/)?[a-z0-9-]+\.bin$/);
});
