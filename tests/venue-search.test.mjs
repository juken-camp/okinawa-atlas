import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { branchCaption, branchHit, branchQuery } from "../branch-search.ts";
import { pairedFacility } from "../paired-facility.ts";
import { findPlaces, prepareSearch, sourceLandmark, uniquePlace } from "../explore.ts";
import { loadDistricts } from "../locality.ts";
import { meetingPlace } from "../meeting.ts";
import { searchAt } from "../place-search.ts";
import { selectedCaption } from "../selected-place.ts";

test("店名と支店名の両方があっても、種別や座標が違えば結び付けない", () => {
  const rows = JSON.parse(readFileSync("place-branches.json", "utf8"));
  let total = 0;
  for (const [name, kind, lon, lat, label] of rows) {
    const p = { name, kind, lon, lat };
    assert.equal(branchCaption(p), label);
    const q = branchQuery(name + "　" + label);
    if (/^\d+階$/.test(label)) {
      assert.equal(q, undefined);
      continue;
    }
    total++;
    assert.equal(q.complete, true, label);
    assert.equal(branchHit(q, p, ""), true, label);
    assert.equal(branchHit(q, { ...p, kind: "駐車場" }, ""), false);
    assert.equal(branchHit(q, { ...p, lon: lon + 0.00001 }, ""), false);
    assert.equal(branchQuery(label)?.complete, false);
  }
  assert.equal(total, 86);
  assert.equal(branchQuery("ローソン 那覇空港 国内線3F店"), undefined);
  assert.equal(branchQuery("ローソン 那覇空港国際線ターミナル店・2階"), undefined);
  assert.equal(branchQuery("名護市ローソン那覇空港国内線2F店").city, "名護市");
  assert.equal(branchQuery("トヨタレンタカー那覇空港店").records.length, 2);
});

test("公表施設名と番地が両方一致。順序・全角・丁目・県名・公表した事業所番号", () => {
  const pairs = [
    ["イオン那覇店", "那覇市金城5-10-2"],
    ["イオン名護店", "名護市字名護見取川原4472"],
    ["イオンスタイルてだこ浦西駅前", "浦添市前田３丁目１９番４０号"],
    ["イオンモール沖縄ライカム", "中頭郡北中城村字ライカム１番地"],
    ["マックスバリュ牧志店", "那覇市牧志2-10-1"],
    ["マックスバリュ若狭店", "那覇市若狭一丁目19-1"],
    ["ユニオン津嘉山店", "南風原町字津嘉山1324"],
    ["サンエー石嶺店", "那覇市首里石嶺町3-4-1"],
    ["沖縄コンベンションセンター", "宜野湾市真志喜4丁目3-1"],
    ["おきなわワールド", "南城市玉城字前川1336"],
    ["沖縄アリーナ", "沖縄市山内1-16-1"],
    ["沖縄県総合運動公園", "沖縄市比屋根5-3-1"],
    ["宮古島市役所", "宮古島市平良字西里1140"],
    ["浦添市役所", "浦添市安波茶1 1 1"],
    ["糸満市役所", "糸満市潮崎町1丁目1"],
    ["豊見城市役所", "豊見城市宜保一丁目1番地1"],
    ["南城市役所", "南城市佐敷字新里1870"],
    ["今帰仁村役場", "国頭郡今帰仁村字仲宗根219"],
    ["読谷村役場", "中頭郡読谷村字座喜味2901番地1"],
    ["北谷町役場", "中頭郡北谷町桑江一丁目1番1号"],
    ["西原町役場", "西原町字与那城140番地の1"],
    ["沖縄県立中部病院", "うるま市字宮里281"],
    ["琉球大学病院", "宜野湾市字喜友名1076"],
    ["ガンガラーの谷", "南城市玉城字前川202"],
    ["宮古空港", "宮古島市平良字下里1657-128"],
  ];
  for (const [name, address] of pairs) {
    for (const text of [name + address, address + "　" + name, name + "  沖縄県 " + address])
      assert.equal(pairedFacility(text)?.name, name, text);
    for (const text of [name, address, "沖縄県" + address])
      assert.equal(pairedFacility(text), undefined, text);
    for (const [other] of pairs)
      if (other !== name) assert.ok(!pairedFacility(other + " " + address), other + address);
  }
  for (const [text, expected] of [
    ["宮古島市役所 総合庁舎　〒906-8501 沖縄県宮古島市平良字西里1140", "宮古島市役所"],
    ["サンエー Ｖ２１食品館 石嶺店　那覇市 首里石嶺町 ３－４－１", "サンエー石嶺店"],
    ["イオンライカム 日本、〒901-2306 沖縄県北中城村ライカム1", "イオンモール沖縄ライカム"],
    ["Miyako Airport, 1657-128 Hirara Shimozato Miyakojima City", "宮古空港"],
    ["281 Miyazato Uruma Okinawa 904-2293 県立中部病院", "沖縄県立中部病院"],
  ]) assert.equal(pairedFacility(text)?.name, expected, text);
  for (const text of [
    "宮古島市平良字西里186 宮古島市役所", "宮古島市役所 〒906-8000 宮古島市平良字西里1140",
    "イオンライカム 中城村ライカム1", "イオンライカム 国頭郡北中城村ライカム1",
    "読谷村役場 読谷村字座喜味2901", "北谷町役場 北谷町桑江1-1-1-1",
    "北谷町役場 1-1-1 Kuwae Chatan Town Kunigami District",
    "沖縄県立中部病院 〒904-2222 うるま市字宮里281",
    "琉球大学病院 うるま市字宮里281", "南城市玉城字前川202-1 ガンガラーの谷",
    "宮古空港 宮古島市平良下里1657丁目128", "浦添市役所 浦添市安波茶1 11",
  ]) assert.ok(!pairedFacility(text), text);
});

test("共通検索の店舗・同名レンタサイクル・住所の扱いを分け、初期索引を再利用する", async t => {
  const previous = globalThis.window;
  globalThis.window = { setTimeout, clearTimeout };
  t.after(() => {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  });
  const requests = [];
  t.mock.method(globalThis, "fetch", async path => {
    assert.match(path, /^\.\/(?:addresses\/)?[a-z0-9-]+\.bin$/);
    requests.push(path);
    return new Response(readFileSync("public/" + path));
  });
  const terminal = "ローソン那覇空港国内線2F店";
  // verify.mjs runs the checks in one process. Exercise an uncached
  // search module even when another test has loaded the shared index.
  const cold = await import("../explore.ts?beforeBranches");
  assert.deepEqual(cold.findPlaces(terminal), []);
  await loadDistricts();
  assert.equal(await prepareSearch(() => {}), false);
  assert.equal(findPlaces(terminal)[0]?.name, "ローソン");
  const count = requests.length;
  const box = { isConnected: true, value: "", closest() {}, addEventListener() {}, focus() {} };
  t.after(() => { box.isConnected = false; });
  let result;
  searchAt(box, meetingPlace("a04"), true, (places, note, hints) => {
    result = { text: box.value, places, note, hints };
  });
  const search = async text => {
    box.value = text;
    box.oninput();
    const until = Date.now() + 60000;
    while (result?.text !== text || /確認中|読み込み中/.test(result.note)) {
      assert.ok(Date.now() < until, text);
      await delay(3);
    }
    return result;
  };
  const shop = await search("ﾛｰｿﾝ　那覇空港 国内線２階店");
  assert.deepEqual(shop.hints, ["那覇空港 国内線2F店"]);
  const [point] = shop.places;
  assert.equal(point.name, "ローソン");
  assert.equal(point.lon, 127.65098);
  assert.equal(point.lat, 26.20749);
  assert.equal(selectedCaption(point), shop.hints[0]);
  assert.equal(uniquePlace(terminal), point);
  assert.equal((await search("那覇空港 国内線2F店")).places[0], point);
  assert.equal(uniquePlace("那覇空港 国内線2F店"), undefined);
  assert.equal((await search("名護市" + terminal)).places.length, 0);
  const twin = await search("ローソン北谷美浜二丁目店");
  assert.deepEqual(twin.places.map(p => p.kind), ["コンビニ", "レンタサイクル"]);
  assert.equal((await search("ローソン北谷美浜二丁目店 レンタサイクル")).places[0], twin.places[1]);
  const cars = "トヨタレンタカー那覇空港店";
  const same = await search(cars);
  assert.equal(same.places.length, 2);
  assert.notEqual(same.hints[0], same.hints[1]);
  assert.equal(uniquePlace(cars), undefined);
  for (const q of ["ファミリーマート伊江東店", "ファミリーマート宮古下里南店"])
    assert.deepEqual((await search(q)).places.map(p => p.name), [q]);
  const island = await search("ファミリーマート石垣730記念碑前店");
  assert.equal(island.places[0].lon, 124.15762);
  assert.deepEqual(island.hints, ["石垣730記念碑前店"]);
  const hall = await search("宮古島市役所　宮古島市平良字西里1140");
  assert.equal(hall.places.length, 1);
  assert.equal(hall.places[0].kind, "公共施設");
  assert.equal(hall.places[0].byAddress, true);
  assert.equal(sourceLandmark(hall.places[0]), undefined);
  assert.match(hall.note, /施設の代表点/);
  assert.deepEqual((await search("宮古島市役所 宮古島市平良西里186")).places, []);
  assert.equal((await search("宜野湾市真志喜４丁目３番１号　沖縄コンベンションセンター")).places[0].kind, "会議場");
  assert.equal(requests.length, count);

  const centre = "サンエー具志川メインシティ";
  const tenant = "ダイソー" + centre;
  assert.equal(uniquePlace(centre)?.name, centre);
  assert.equal(uniquePlace(tenant)?.name, "ダイソー");
  const stores = await search(centre + "の近くのコンビニ");
  assert.equal(stores.places.length, 8);
  assert.match(stores.note, /「サンエー具志川メインシティ」の代表点/);
  const parks = await search(centre + "周辺の駐車場");
  assert.match(parks.note, /^サンエー具志川メインシティの半径2 km/);
  assert.match((await search(tenant + "の近くのコンビニ")).note,
    /「ダイソー サンエー具志川メインシティ」の代表点/);

  const cafe = await search(terminal + "の周辺のカフェ");
  assert.match(cafe.note, /「ローソン 那覇空港 国内線2F店」の代表点/);
  assert.ok(cafe.places.length);
  const carPark = await search("ファミリーマート石垣730記念碑前店周辺の駐車場");
  assert.match(carPark.note, /石垣730記念碑前店の半径2 km/);
  assert.ok(carPark.places.length && carPark.places.every(p => p.lon < 125));
  for (const q of [cars, "那覇空港 国内線2F店"])
    assert.deepEqual((await search(q + "周辺の駐車場")).places, []);
  assert.equal((await search("ユニオン津嘉山店駐車場")).places[0].name, "ユニオン津嘉山店駐車場");
});
