import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { areaOf } from "../map-state.ts";
import { decodePlaceDistricts } from "../place-areas.ts";
import {
  amenityQuery,
  findAmenities,
  indexAmenities,
} from "../amenity-search.ts";
import { municipality, regionalCategory } from "../search-region.ts";

const unpack = (key) =>
  JSON.parse(gunzipSync(readFileSync(`public/${key}.bin`)));
const civic = unpack("municipal-restrooms"),
  network = unpack("amenities");
const items = indexAmenities(network, civic);
const locate = decodePlaceDistricts(unpack("place-areas"));
const area = (p) => {
  const a = locate(p);
  return a ? a.city + " " + a.name : "";
};
const anchor = { lon: 127.68, lat: 26.212 };
function find(text, origin = anchor) {
  return findAmenities(
    { items, missing: false },
    amenityQuery(text),
    origin,
    area,
  ).places;
}

test("公衆トイレ資料を独立して配布し、個々の提供元と加工元を表示", () => {
  const sources = JSON.parse(readFileSync("scripts/toilet-sources.json"));
  const credits = readFileSync("public/amenities.txt", "utf8");
  for (const row of sources) {
    assert.ok(credits.includes(row.catalog) && credits.includes(row.title));
    assert.match(row.sha256, /^[a-f0-9]{64}$/);
  }
  assert.equal(sources.length, 10);
  assert.equal(civic.length, 230);
  assert.equal(new Set(civic.map((r) => r[3])).size, 8);
  assert.equal(new Set(civic.map((r) => r[1] + "," + r[2])).size, 230);
  assert.equal(civic.filter((p) => p[5] & 1).length, 111);
  assert.equal(civic.filter((p) => p[5] & 2).length, 17);
  for (const [name, lon, lat, city, where, f, kana] of civic) {
    assert.ok(areaOf({ lon, lat }) >= 0 && f >= 0 && f <= 3 && name);
    assert.ok(sources.some((r) => r.city === city));
    assert.doesNotMatch(name + where + kana, /故障|閉鎖|工事|利用不可|廃止/);
  }
});
test("名称・位置が食い違う自治体記録は案内せず、同名の別の公園は保つ", () => {
  const held = JSON.parse(readFileSync("scripts/toilet-review.json"));
  assert.equal(held.length, 13);
  assert.equal(new Set(held.map((r) => JSON.stringify(r))).size, held.length);
  for (const [city, name, address, lon, lat] of held) {
    assert.ok(name && address.includes(city));
    assert.ok(!civic.some((r) => r[1] === lon && r[2] === lat), name);
  }
  assert.deepEqual(find("辺野古近隣公園 トイレ"), []);
  const nago = find("トイレ", { lon: 127.97761, lat: 26.59161 });
  assert.ok(nago.length && nago.every((p) => !p.name.includes("辺野古近隣公園")));
  const original = find("諸見里公園 トイレ");
  assert.ok(original.some((p) => p.lon === 127.792244 && p.lat === 26.331385));
  assert.ok(!original.some((p) => p.lon === 127.78215 && p.lat === 26.31846));
  assert.ok(civic.some((r) => r[0] === "豊原農村公園" && r[1] === 127.854059));
});
test("屋外設備は道路圏内の代表位置を持ち、重複や別資料からの設備転記がない", () => {
  assert.equal(network.length, 1854);
  assert.equal(
    new Set(network.map((p) => p[1] + "," + p[2])).size,
    network.length,
  );
  for (const [k, lon, lat, f, near, bearing] of network) {
    assert.ok(areaOf({ lon, lat }) >= 0);
    assert.ok(bearing === -1 || (bearing >= 0 && bearing < 360));
    assert.ok(k === "トイレ" ? f >= 0 && f <= 3 : f === 0);
    assert.ok(near.length <= 26 && !/[<>]/.test(near));
  }
  assert.equal(items.length, 2074);
  assert.equal(items.filter((t) => t.p.kind === "自販機").length, 612);
  const paired = indexAmenities(
    [["トイレ", 127.681, 26.2, 3, "", -1]],
    [["公園", 127.681, 26.2001, "那覇市", "", 0, ""]],
  );
  assert.equal(paired.length, 1);
  assert.equal(paired[0].flags, 0);
  assert.doesNotMatch(paired[0].p.amenity, /車いす|乳幼児/);
});
test("地名、機器、設備条件の組み合わせで、明記のない設備は案内しない", () => {
  const named = find("県庁前駅 トイレ");
  assert.equal(named.length, 1);
  assert.equal(named[0].name, "パレット市民トイレ");
  assert.match(named[0].amenity, /エスカレーター正面/);
  const access = find("那覇市の車椅子対応トイレ");
  assert.equal(access.length, 4);
  assert.deepEqual(access, find("Naha wheelchair WC"));
  assert.ok(access.every((p) => p.amenity.includes("車いす対応")));
  assert.deepEqual(find("乳幼児用設備 トイレ 那覇市"), named);
  assert.deepEqual(find("那覇市 おむつ交換台 トイレ"), []);
  assert.deepEqual(find("那覇市 乳幼児用設備 車いす トイレ"), named);
  for (const q of [
    "ＡＴＭ",
    "近くの自販機",
    "お手洗い",
    "自動販売機",
    "bench",
    "水のみ場",
    "給水スポット",
    "郵便ポスト",
    "restroom",
    "vending machines",
    "drinking water",
  ]) {
    const ps = find(q);
    assert.ok(ps.length > 0 && ps.length <= 24, q);
    assert.ok(ps.every((p) => areaOf(p) === 0));
    assert.equal(
      new Set(ps.map((p) => p.name + area(p) + p.amenity)).size,
      ps.length,
    );
  }
  for (const q of [
    "ATMOS",
    "カフェ ポストカード",
    "那覇市泉崎1-1-1",
    "26.212,127.65",
    "国際通り",
    "ポストホテル",
  ])
    assert.equal(amenityQuery(q), undefined, q);
});
test("機器単独は同じ検索エリアに限定、地名を指定すれば別の島を探せる", () => {
  const ishigaki = { lat: 24.34, lon: 124.15 };
  const places = find("トイレ", ishigaki);
  assert.ok(places.length && places.every((p) => areaOf(p) === 3));
  const island = find("石垣島 ＡＴＭ");
  assert.ok(island.length > 0);
  assert.deepEqual(island, find("Ishigaki ATM"));
  assert.ok(island.every((p) => area(p).startsWith("石垣市 ")));
  const town = find("中城村 トイレ");
  assert.ok(town.length && town.every((p) => area(p).startsWith("中城村 ")));
  const cafe = new Map([
    ["かふぇ", "カフェ"],
    ["beach", "ビーチ"],
    ["bus stop", "バス停"],
  ]);
  for (const [q, city] of [
    ["ちゃたんのかふぇ", "北谷町"],
    ["Nanjō city beach", "南城市"],
    ["bus stop ginowan", "宜野湾市"],
    ["北中城 village beach", "北中城村"],
  ])
    assert.equal(regionalCategory(q, cafe)?.city, city);
  assert.equal(regionalCategory("beachside resort", cafe), undefined);
  assert.equal(municipality("kin"), "金武町");
  assert.equal(municipality("okinawa"), undefined);
  for (const city of new Set(unpack("districts").map((r) => r[0])))
    assert.equal(municipality(city), city);
});
