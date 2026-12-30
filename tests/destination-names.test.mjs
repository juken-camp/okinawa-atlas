import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import {
  findPlaces, landmarkAliases, placeDistrict, points, prepareSearch, routeLocation, sourceLandmark,
} from "../explore.ts";
import { namedDestination, reviewedDestination, extraDestinations } from "../destination-names.ts";
import { Network } from "../foot.ts";
import { loadDistricts } from "../locality.ts";
import { meetingPlace, meetingOffer } from "../meeting.ts";
import { parentPlace } from "../passenger-access.ts";
import { searchAt } from "../place-search.ts";
import { placeNames } from "../route-view.ts";

const naha = meetingPlace("a01");
const isg = meetingPlace("a04");
const mmy = meetingPlace("a03");
const first = (q, origin) => findPlaces(q, origin)[0];

// A distinct module instance gives us the initial index even if another test
// in verify.mjs already loaded the optional dictionaries.
test("追加辞書の読込前も空港や本部港を検索でき、未確認の別の港は案内しない", async () => {
  const { findPlaces: basic } = await import("../explore.ts?beforeDestinations");
  for (const [q, name] of [
    ["Motobu Port", "本部港"], ["New Ishigaki Airport", "新石垣空港"],
    ["Miyakojima Airport", "宮古空港"], ["琉大病院", "琉球大学病院"],
    ["ＡＥＯＮ　ＭＡＬＬ　Ｏｋｉｎａｗａ　Ｒｙｃｏｍ", "イオンモール沖縄ライカム"],
  ]) assert.equal(basic(q, isg)[0]?.name, name, q);
  assert.deepEqual(basic("Zamami Port", isg), []);
  assert.deepEqual(basic("SHI", isg), []);
  for (const p of extraDestinations) {
    assert.equal(basic(p.name)[0], p);
    assert.match(p.amenity, /代表点/);
    assert.ok(!points.includes(p));
    assert.equal(sourceLandmark(p), undefined);
    assert.equal(meetingOffer({ origin: naha, destination: p, mode: "walk" }), undefined);
  }
});

test("施設名の別名・読みとほかの候補を住所・施設検索の同じ辞書で検証", async t => {
  const old = globalThis.window;
  globalThis.window = { setTimeout, clearTimeout };
  t.after(() => {
    if (old === undefined) delete globalThis.window;
    else globalThis.window = old;
  });
  const requests = [];
  t.mock.method(globalThis, "fetch", async path => {
    requests.push(path);
    assert.match(path, /^\.\/[a-z0-9-]+\.bin$/);
    return new Response(readFileSync("public/" + path));
  });
  await loadDistricts();
  assert.equal(await prepareSearch(() => {}), false);
  const loaded = requests.length;

  await t.test("離れた島や同名の設備が出発地でも指定した施設を優先する", () => {
    for (const [q, name, kind] of [
      ["Motobu Port", "本部港", "港"],
      ["Zamami Port", "座間味港フェリーターミナル", "港"],
      ["Miyakojima Airport", "宮古空港", "空港"],
      ["New Ishigaki Airport", "新石垣空港", "空港"],
      ["New Ishigaki Airport International Terminal", "新石垣空港 国際線ターミナル", "旅客棟"],
      ["石垣島 離島ターミナル", "石垣港離島ターミナル", "港"],
      ["西表島 上原港", "上原港フェリターミナル", "港"],
      ["Taketomi Port", "竹富", "港"], ["竹富港", "竹富", "港"],
      ["運天港", "運天港", "港"], ["あざまこう", "安座真港カーフェリー乗場", "港"],
      ["イオンライカム", "イオンモール沖縄ライカム", "商店"],
      ["AEON MALL Okinawa Rycom", "イオンモール沖縄ライカム", "商店"],
      ["沖縄ワールド", "おきなわワールド", "テーマパーク"],
      ["Okinawa World", "おきなわワールド", "テーマパーク"],
      ["イーアス沖縄豊崎", "iias沖縄豊崎", "商店"],
      ["Ashibinaa", "沖縄アウトレットモールあしびなー", "商店"],
      ["サンエー那覇メインプレイス", "那覇メインプレイス", "商店"],
      ["Mihama American Village", "アメリカンビレッジ", "商店"],
      ["Sēfa-Utaki", "斎場御嶽", "観光"],
      ["県庁", "沖縄県庁", "公共施設"],
      ["県立図書館", "沖縄県立図書館", "図書館"],
      ["沖縄県立中部病院", "沖縄県立中部病院", "病院"],
      ["Okinawa Convention Center", "沖縄コンベンションセンター", "会議場"],
      ["Valley of Gangala", "ガンガラーの谷", "観光"],
    ]) {
      const ref = namedDestination(q);
      assert.ok(ref, q);
      for (const origin of [naha, isg, mmy]) {
        const p = first(q, origin);
        assert.deepEqual([p?.name, p?.kind], [name, kind], q + " from " + origin.name);
        assert.equal(reviewedDestination(p), ref);
      }
    }
    const minna = first("水納港");
    assert.equal(first("本部町 港", minna).name, "水納港");
    assert.equal(sourceLandmark(first("Motobu Port", minna)), meetingPlace("f04"));
    assert.equal(first("Zamami Port", first("慶留間港")).name, "座間味港フェリーターミナル");
    assert.equal(first("Miyakojima Airport", first("下地島空港")), mmy);
    assert.equal(first("New Ishigaki Airport", first("OTSレンタカー 新石垣空港前店")), isg);
  });

  await t.test("同名設備、支店、バス停、駅には施設の別名や共有IDを渡さない", () => {
    const shops = findPlaces("イオンモール沖縄ライカム");
    const mall = shops[0];
    assert.equal(sourceLandmark(mall), meetingPlace("s02"));
    for (const kind of ["バス停", "レンタサイクル", "ガソリンスタンド"]) {
      const p = shops.find(row => row.kind === kind);
      assert.ok(p, kind);
      assert.equal(landmarkAliases(p), "");
      assert.equal(sourceLandmark(p), undefined);
      assert.equal(first("イオンライカム", p), mall);
    }
    assert.equal(landmarkAliases({ ...mall, lon: mall.lon + 0.00001 }), "");
    assert.equal(landmarkAliases({ ...mall, kind: "バス停" }), "");
    assert.equal(landmarkAliases({ ...mall, name: mall.name + "前" }), "");
    for (const [q, kind] of [
      ["イオンライカム バス停", "バス停"], ["イオンライカム レンタサイクル", "レンタサイクル"],
      ["ライカム 給油所", "ガソリンスタンド"], ["那覇空港駅", "駅"],
      ["市立病院前駅", "駅"], ["Naha City Hospital", "病院"],
      ["Naha City Hospital Station", "駅"], ["New Ishigaki Airport Rental Car", "レンタカー"],
      ["県立図書館八重山分館", "図書館"], ["中部病院入口", "バス停"],
      ["ドトールコーヒーショップ 沖縄県立中部病院店", "カフェ"], ["津堅診療所", "クリニック"],
    ]) assert.equal(first(q)?.kind, kind, q);
    assert.equal(first("県立図書館八重山分館").name, "沖縄県立図書館八重山分館");
    assert.ok(findPlaces("沖縄県立中部病院").some(p => p.kind === "カフェ"));
    assert.ok(findPlaces("沖縄県立中部病院").some(p => p.kind === "クリニック"));
    assert.ok(findPlaces("本部港").some(p => p.kind === "駐車場"));
    assert.ok(findPlaces("本部港").some(p => p.kind === "バス停"));
    assert.equal(first("みやこ下地島空港ターミナル").ref, "bs2486");
  });

  await t.test("西原町の旧院は病院検索から除外し、過去の停留所には移転先を表示", () => {
    const former = first("旧琉球大学病院前");
    assert.equal(former.kind, "バス停");
    const queries = [
      "琉大病院", "りゅうだいびょういん", "琉球大学病院", "琉球大学医学部附属病院",
      "琉球大学医学部付属病院", "University of the Ryukyus Hospital", "Ryūkyū Daigaku Byōin",
    ];
    for (const q of queries) {
      const results = findPlaces(q, former);
      assert.equal(results[0]?.name, "琉球大学病院", q);
      assert.equal(results[0]?.kind, "病院", q);
      assert.equal(placeDistrict(results[0]), "宜野湾市 字喜友名");
      assert.match(placeNames(results), /2025年1月に西普天間へ移転/);
      assert.ok(!results.some(p => p.name === "琉球大学医学部附属病院"));
    }
    assert.ok(!findPlaces("病院", former).some(p => p.name === "琉球大学医学部附属病院"));
    assert.equal(first("琉球大学病院 バス停", former).name, "琉球大学病院");
    assert.match(placeNames(findPlaces("琉球大学病院前")), /2022年度資料.*移転前の西原町/s);
    assert.equal(first("琉球大学病院立体駐車場").kind, "駐車場");
    assert.equal(first("琉大").name, "琉球大学　千原キャンパス");
  });

  await t.test("学校を含む実際の検索欄で「こう」と「こうこう」を区別する", () => {
    const input = { value: "", isConnected: true, addEventListener() {}, closest() {}, focus() {} };
    let rows;
    searchAt(input, isg, true, results => { rows = results; });
    const query = text => {
      input.value = text;
      input.oninput();
      return rows;
    };
    for (const q of ["とまりこう", "トマリコウ"]) {
      const places = query(q);
      assert.deepEqual(places.slice(0, 2).map(parentPlace), ["とまりん", "泊港"]);
      assert.ok(places.some(p => p.name === "泊高校" && p.school != null));
    }
    for (const [q, expected] of [
      ["泊高校", "泊高校"], ["沖縄県立泊高等学校", "泊高校"], ["とまりこうこう", "泊高校"],
      ["なはこうこう", "那覇高校"], ["もとぶこうこう", "本部高校"],
    ]) {
      const [p] = query(q);
      assert.equal(p.name, expected, q);
      assert.ok(p.school != null, q);
    }
    assert.equal(query("なはこう")[0].name, "那覇港フェリーターミナル");
    assert.equal(query("もとぶこう")[0].name, "本部港");
    input.isConnected = false;
  });
  assert.equal(requests.length, loaded);
});

test("追加した代表点は道路の終点に置き換えず、敷地内の未計算距離を返す", () => {
  for (const mode of ["walk", "car"]) {
    const net = new Network(Uint8Array.from(gunzipSync(readFileSync("public/" + mode + "-0.bin"))).buffer, mode);
    for (const avoid of mode === "walk" ? [false, true] : [false]) {
      const legs = net.routes(routeLocation(naha), extraDestinations.map(routeLocation), avoid);
      for (const [i, p] of extraDestinations.entries()) {
        const leg = legs[i];
        assert.ok(leg && leg.length > 5000, mode + p.name);
        assert.ok(leg.gaps[1] > 5 && leg.gaps[1] < 60, p.name);
        assert.notDeepEqual(leg.path.at(-1), { lon: p.lon, lat: p.lat });
      }
    }
  }
});
