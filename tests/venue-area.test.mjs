import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findPlaces, placeDistrict, prepareSearch, uniquePlace } from "../explore.ts";
import { loadDistricts } from "../locality.ts";
import { findParkingAround, parkingAroundQuery } from "../around-search.ts";
import { loadParks } from "../parking-search.ts";
import { namedDestination } from "../destination-names.ts";
import { venueArea } from "../venue-area.ts";

test("施設索引の後に境界を取得しても、名称と市町村が一致した地点だけ復帰", () => {
  const p = namedDestination("ヒルトン沖縄宮古島リゾート");
  const item = { p, name: p.name.toLowerCase(), city: "" };
  let city = "", checks = 0;
  const verify = venueArea("宮古島市 " + p.name, s => s.toLowerCase(), () => {
    checks++;
    return city;
  }, () => undefined);
  assert.equal(verify({ ...item, name: "別のホテル" }), undefined);
  assert.equal(checks, 0);
  assert.equal(verify(item), undefined);
  city = "石垣市";
  assert.equal(verify(item), undefined);
  city = "宮古島市";
  assert.equal(verify(item).p, p);
  assert.equal(verify({ ...item, city: "石垣市" }), undefined);
});

test("施設名と所在地を前後・括弧付きで貼り付け、実在する同じ地点を優先", async t => {
  const old = globalThis.window;
  globalThis.window = { setTimeout, clearTimeout };
  t.after(() => {
    if (old === undefined) delete globalThis.window;
    else globalThis.window = old;
  });
  t.mock.method(globalThis, "fetch", async file => {
    assert.match(file, /^\.\/[a-z0-9-]+\.bin$/);
    return new Response(readFileSync("public/" + file));
  });
  await loadDistricts();
  assert.equal(await prepareSearch(() => {}), false);
  const parks = await loadParks();
  const from = uniquePlace("那覇空港");
  for (const [title, input] of [
    ["ホテル コレクティブ", "沖縄県那覇市松尾２丁目　ホテルコレクティブ"],
    ["沖縄ホテル", "沖縄ホテル（那覇市）"],
    ["沖縄ホテル", "沖縄県那覇市 沖縄ホテル"],
    ["イーフビーチホテル", "イーフビーチホテル 沖縄県島尻郡久米島町"],
    ["Hilton Okinawa Miyako Island Resort", "宮古島市 Hilton Okinawa Miyako Island Resort"],
    ["Hilton Okinawa Miyako Island Resort", "ヒルトン沖縄宮古島リゾート 沖縄県宮古島市"],
    ["アートホテル石垣島", "沖縄県石垣市（アートホテル石垣島）"],
    ["ヒルトン沖縄北谷リゾート", "ヒルトン沖縄北谷リゾート 北谷町"],
    ["宮古空港", "沖縄県宮古島市　宮古空港"],
    ["イオン那覇店", "イオン那覇店（沖縄県那覇市）"],
    ["沖縄コンベンションセンター", "沖縄県宜野湾市 沖縄コンベンションセンター"],
  ]) {
    const point = findPlaces(title, from)[0];
    assert.equal(point.name, title);
    assert.deepEqual(findPlaces(input, from, 1)[0], point, input);
    assert.deepEqual(uniquePlace(input), point, input);
    const q = parkingAroundQuery(input + "周辺の駐車場");
    const nearby = findParkingAround(q, from, { points: [] }, parks, false);
    assert.deepEqual(nearby.at, point, input);
    assert.equal(findParkingAround(q, from, { points: [] }, parks, true).at, undefined);
  }
  for (const input of [
    "沖縄県那覇市 アパホテル", "沖縄県名護市 沖縄ホテル",
    "沖縄県島尻郡北谷町 ヒルトン沖縄北谷リゾート",
    "沖縄県那覇市松尾一丁目 ホテルコレクティブ",
    "沖縄県那覇市松尾2-99-1 ホテルコレクティブ",
    "沖縄県那覇市字大道 沖縄ホテル 駐車場",
  ]) assert.equal(uniquePlace(input), undefined, input);
  assert.equal(placeDistrict(uniquePlace("アパホテル（石垣市）")).split(" ")[0], "石垣市");
  assert.equal(findPlaces("沖縄ホテル レンタサイクル", from)[0].kind, "レンタサイクル");
  assert.equal(findPlaces("那覇市 ホテル", from)[0].kind, "宿泊");
  assert.equal(findPlaces("宮古島市 空港", from)[0].kind, "空港");
});
