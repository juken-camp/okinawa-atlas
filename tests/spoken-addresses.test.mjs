import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { addressBook, parseAddress } from "../address-search.ts";
import { publishedFacility } from "../address-facilities.ts";
import { includeCampuses } from "../drive/places.ts";
import { municipality } from "../search-region.ts";

const bytes = id => gunzipSync(readFileSync("public/" + id + ".bin"));
const index = JSON.parse(bytes("addresses/index"));
const lookup = addressBook(
  async () => index, async id => bytes("addresses/" + id),
  async () => JSON.parse(bytes("address-labels")),
);
const result = text => lookup(parseAddress(text));

test("数字間の空白を連結せず、丁目・番・号の読みと桁を区別する", async () => {
  const office = (await result("那覇市泉崎1-1-1")).points;
  assert.equal(office[0].name, "那覇市泉崎1丁目1番1号");
  for (const text of [
    "那覇市泉崎 1丁目 1 1", "那覇市泉崎１　１　１",
    "那覇市泉崎一丁目一番一号", "ナハ市泉崎1ちょうめ1ばん1ごう",
    "オキナワケン ナハシ イズミザキ １チョウメ １バン １ゴウ",
    "〒900 0021 那覇市泉崎1-1-1", "900 - 0021 那覇市泉崎1丁目1 1",
    "日本、〒 ９００　－　００２１ 沖縄県那覇市泉崎1-1-1",
    "〒900-0021 なはしいずみざき1 1 1", "1 1 1 Izumizaki Naha",
    "Izumizaki 1 1 1, Naha-shi, Okinawa 900-0021",
  ]) assert.deepEqual((await result(text)).points, office, text);
  assert.notDeepEqual((await result("那覇市泉崎1丁目11")).points, office);
  assert.deepEqual(parseAddress("浦添市内間三丁目二十六番一号").tail, [26, 1]);
  for (const invalid of [
    "那覇市泉崎 1 1 0", "那覇市泉崎1 1 1 1 1", "泉崎1 1 1号 2階",
    "那覇市泉崎1/1/1", "1 1 1 Izumizaki, Naha Town",
  ]) assert.equal(parseAddress(invalid), undefined, invalid);
});

test("市町村の明示された読みを全町域で照合。郡名・市町村名・枝番と郵便番号を尊重", async () => {
  const cityKana = new Map([
    ["那覇市", "なはし"], ["宜野湾市", "ぎのわんし"], ["石垣市", "いしがきし"],
    ["浦添市", "うらそえし"], ["名護市", "なごし"], ["糸満市", "いとまんし"],
    ["沖縄市", "おきなわし"], ["豊見城市", "とみぐすくし"], ["うるま市", "うるまし"],
    ["宮古島市", "みやこじまし"], ["南城市", "なんじょうし"], ["国頭村", "くにがみそん"],
    ["大宜味村", "おおぎみそん"], ["東村", "ひがしそん"], ["今帰仁村", "なきじんそん"],
    ["本部町", "もとぶちょう"], ["恩納村", "おんなそん"], ["宜野座村", "ぎのざそん"],
    ["金武町", "きんちょう"], ["伊江村", "いえそん"], ["読谷村", "よみたんそん"],
    ["嘉手納町", "かでなちょう"], ["北谷町", "ちゃたんちょう"], ["北中城村", "きたなかぐすくそん"],
    ["中城村", "なかぐすくそん"], ["西原町", "にしはらちょう"], ["与那原町", "よなばるちょう"],
    ["南風原町", "はえばるちょう"], ["渡嘉敷村", "とかしきそん"], ["座間味村", "ざまみそん"],
    ["粟国村", "あぐにそん"], ["渡名喜村", "となきそん"], ["南大東村", "みなみだいとうそん"],
    ["北大東村", "きただいとうそん"], ["伊平屋村", "いへやそん"], ["伊是名村", "いぜなそん"],
    ["久米島町", "くめじまちょう"], ["八重瀬町", "やえせちょう"], ["多良間村", "たらまそん"],
    ["竹富町", "たけとみちょう"], ["与那国町", "よなぐにちょう"],
  ]);
  for (const [city, reading] of cityKana) assert.equal(municipality(reading), city);
  for (const [city, , reading, chome] of index.towns) {
    const body = reading + (chome ? chome + "丁目" : "") + "1";
    assert.deepEqual(parseAddress(cityKana.get(city) + body), parseAddress(city + body), city);
  }
  for (const [jp, other] of [
    ["石垣市字白保1960-104", "イシガキシアザシラホ1960 104"],
    ["宮古島市平良字下里1657-128", "ミヤコジマシヒララシモザト1657 128"],
    ["北谷町美浜9-1", "オキナワケン ナカガミグン チャタンチョウ ミハマ９ １"],
    ["南城市知念字安座真1", "ナンジョウシチネンアザアザマ1"],
    ["浦添市西洲3-1-1", "ウラソエシイリジマ3 1 1"],
  ]) {
    const actual = await result(other);
    assert.ok(actual.points.length, other);
    assert.deepEqual(actual.points, (await result(jp)).points, other);
  }
  for (const text of [
    "ナハチョウイズミザキ1-1-1", "ナハシシラホ1960-104",
    "クニガミグンチャタンチョウミハマ9 1", "〒904-0115 ナハシイズミザキ1 1 1",
    "〒904 0115 那覇市泉崎1-1-1", "904 - 0115 ナハシイズミザキ1 1 1",
    "イシガキシシラホ1960 104 1", "ナハシイズミザキ1 1 1 7",
  ]) assert.deepEqual((await result(text)).points, [], text);
});

test("読みを使った公表住所も番号・市町村・町域が一致した施設や高校に限る", async () => {
  const site = text => publishedFacility(text, parseAddress(text))?.name;
  for (const [address, name] of [
    ["キタナカグスクソンライカム1", "イオンモール沖縄ライカム"],
    ["ギノワンシマシキ4 3 1", "沖縄コンベンションセンター"],
    ["なんじょうしたまぐすくあざまえかわ1336", "おきなわワールド"],
    ["オキナワシヤマウチ1 16 1", "沖縄アリーナ"],
    ["オキナワシヒヤゴン5 3 1", "沖縄県総合運動公園"],
  ]) assert.equal(site(address), name);
  for (const address of [
    "ギノワンシマシキ4 3 1 1", "ナカグスクソンライカム1", "マシキ4 3 1",
    "〒901 2305 キタナカグスクソンライカム1", "〒901 - 8000 北中城村ライカム1",
    "クニガミグンキタナカグスクソンライカム1", "〒901-2305 キタナカグスクソンライカム1",
  ]) assert.equal(site(address), undefined);
  const resolve = async text => includeCampuses((await result(text)).campusAddress ?? text, []);
  assert.equal((await resolve("ウラソエシウチマ3 26 1"))[0].name, "浦添高校");
  assert.deepEqual(await resolve("ウラソエシウチマ3 26 1 9"), []);
});
