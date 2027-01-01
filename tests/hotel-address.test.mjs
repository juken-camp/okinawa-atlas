import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pairedFacility } from "../paired-facility.ts";
import { namedDestination } from "../destination-names.ts";
import { findPlaces, prepareSearch } from "../explore.ts";
import { searchAt } from "../place-search.ts";

// Source links and check date are recorded with the supported pairs.
// Include official Japanese forms when those differ from the map label.
const hotels = [
  ["ホテル日航アリビラ", "904-0393", "中頭郡読谷村字儀間600", "600 Gima, Yomitan, Nakagami-gun"],
  ["ハレクラニ沖縄", "904-0401", "国頭郡恩納村名嘉真1967-1", "1967-1 Nakama, Onna, Kunigami-gun"],
  ["ヒルトン沖縄北谷リゾート", "904-0115", "中頭郡北谷町美浜40-1", "40-1 Mihama, Chatan, Nakagami-gun"],
  ["ダブルツリーbyヒルトン沖縄北谷リゾート", "904-0115", "中頭郡北谷町美浜43", "43 Mihama, Chatan, Nakagami-gun"],
  ["ヒルトン沖縄瀬底リゾート", "905-0227", "国頭郡本部町瀬底5750", "5750 Sesoko, Motobu, Kunigami-gun"],
  ["ヒルトン沖縄宮古島リゾート", "906-0015", "宮古島市平良久貝550-7", "550-7 Hirara Kugai, Miyakojima"],
  ["ダブルツリーbyヒルトン那覇", "900-0034", "那覇市東町3-15", "3-15 Higashimachi, Naha"],
  ["ホテルモントレ沖縄 スパ＆リゾート", "904-0413", "国頭郡恩納村字冨着 1550番地1", "1550-1 Fuchaku, Onna, Kunigami-gun"],
];

test("宿泊施設の公表住所、郵便番号、郡と町名が一致する場合だけ同じ既存地点を返す", () => {
  for (const [hotel, zip, street, roman] of hotels) {
    const site = namedDestination(hotel);
    assert.equal(site?.kind, "宿泊");
    for (const query of [
      hotel + "\n〒" + zip + " 沖縄県" + street,
      "沖縄県" + street + "　" + hotel,
      "〒" + zip + " " + street + "（" + site.name + "）",
      site.name + ", " + roman + ", Okinawa " + zip + ", Japan",
    ]) assert.equal(pairedFacility(query), site, query);
    assert.equal(pairedFacility(hotel + " 〒900-8000 " + street), null);
    assert.equal(pairedFacility(hotel + " " + street + "9"), null);
    assert.equal(pairedFacility(hotel + " " + roman + ", Okinawa 907-0001"), null);
    assert.equal(pairedFacility(street), undefined);
    assert.equal(pairedFacility(hotel), undefined);
  }
  assert.equal(pairedFacility("ヒルトン沖縄北谷リゾート 沖縄県北谷町美浜43"), null);
  assert.equal(pairedFacility("美浜40-1 ヒルトン沖縄北谷リゾート"), undefined);
  assert.equal(pairedFacility("北谷町美浜40-1 ダブルツリーbyヒルトン沖縄北谷リゾート"), null);
  assert.equal(pairedFacility("ヒルトン沖縄北谷リゾート 北谷町美浜4丁目1"), null);
  assert.equal(pairedFacility("ヒルトン沖縄瀬底リゾート 中頭郡本部町瀬底5750"), null);
  assert.equal(pairedFacility("ハレクラニ沖縄 1967-1 Nakama, Onna, Nakagami-gun"), null);
});

test("同じ郵便番号の北谷2館と日英で表記が違う施設を区別し、住所を含む結果に共有名を付けない", async t => {
  const old = globalThis.window;
  const input = { value: "", isConnected: true, focus() {}, closest() {}, addEventListener() {} };
  t.after(() => {
    input.isConnected = false;
    if (old === undefined) delete globalThis.window;
    else globalThis.window = old;
  });
  globalThis.window = { setTimeout, clearTimeout };
  t.mock.method(globalThis, "fetch", async path => {
    assert.match(path, /^\.\/(?:addresses\/)?[a-z0-9-]+\.bin$/);
    return new Response(readFileSync("public/" + path));
  });
  assert.equal(await prepareSearch(() => {}), false);
  let latest;
  searchAt(input, undefined, true, (places, note) => { latest = { q: input.value, places, note }; });
  const enter = value => {
    input.value = value;
    input.oninput();
    assert.equal(latest.q, value);
    return latest;
  };
  for (const [hotel, zip, street] of hotels) {
    const matching = enter("〒" + zip + " 沖縄県" + street + " " + hotel);
    const point = findPlaces(hotel)[0];
    assert.equal(point.kind, "宿泊");
    assert.deepEqual(matching.places, [{ ...point, byAddress: true }]);
    assert.match(matching.note, /代表点.*入口/);
    const wrong = enter("〒" + zip + " 沖縄県" + street + "9 " + hotel);
    assert.deepEqual(wrong.places, []);
    assert.match(wrong.note, /組み合わせ/);
  }
});
