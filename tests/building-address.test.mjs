import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pairedFacility } from "../paired-facility.ts";
import { findPlaces, prepareSearch } from "../explore.ts";
import { searchAt } from "../place-search.ts";

test("公表住所の前後にある建物名を括弧で区切っても、全体が一致した場合だけ受け付ける", () => {
  for (const [name, street] of [
    ["イオン那覇店", "那覇市金城5丁目10-2"],
    ["イオンモール沖縄ライカム", "中頭郡北中城村字ライカム1"],
    ["沖縄コンベンションセンター", "宜野湾市真志喜4丁目3-1"],
    ["宮古空港", "宮古島市平良字下里1657-128"],
    ["宮古島市役所", "宮古島市平良字西里1140"],
    ["糸満市役所", "糸満市潮崎町1丁目1"],
    ["ガンガラーの谷", "南城市玉城字前川202"],
    ["おきなわワールド", "南城市玉城字前川1336"],
    ["琉球大学病院", "宜野湾市字喜友名1076"],
  ]) {
    const exact = pairedFacility(name + " " + street);
    assert.equal(exact.name, name);
    for (const q of [
      "沖縄県" + street + "（" + name + "）", "(" + name + ")\n沖縄県" + street,
      name + "（沖縄県" + street + "）", "(" + street + ") " + name,
    ]) assert.equal(pairedFacility(q), exact, q);
    const labelled = "沖縄県" + street + "　" + name;
    for (const suffix of [" 1F", "　２階", " B1F", " 地下1階"]) {
      assert.ok(!pairedFacility(labelled + suffix));
      assert.deepEqual(pairedFacility(labelled + suffix, true), { ...exact, unverifiedLevel: true });
    }
    for (const suffix of [" 201号室", " 2", " 1F 出入口", " 3-1", " 駐車場"])
      assert.ok(!pairedFacility(labelled + suffix, true));
    assert.ok(!pairedFacility(street + "9（" + name + "）", true));
  }
});

test("階を含む貼り付けは代表点のみ。異なる郵便番号・番地・建物は選ばない", async t => {
  const previous = globalThis.window;
  const input = { value: "", isConnected: true, focus() {}, addEventListener() {}, closest() {} };
  t.after(() => {
    input.isConnected = false;
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  });
  globalThis.window = { setTimeout, clearTimeout };
  t.mock.method(globalThis, "fetch", async file => {
    assert.match(file, /^\.\/(?:addresses\/)?[a-z0-9-]+\.bin$/);
    return new Response(readFileSync("public/" + file));
  });
  assert.equal(await prepareSearch(() => {}), false);
  let latest;
  searchAt(input, undefined, true, (places, note) => { latest = { places, note }; });
  input.value = "那覇市金城5丁目10-2（イオン那覇店） ２Ｆ";
  input.oninput();
  assert.deepEqual(latest.places, [{ ...findPlaces("イオン那覇店")[0], byAddress: true }]);
  assert.match(latest.note, /代表点.*階.*確認できません/);
  for (const q of [
    "〒907-0002 那覇市金城5丁目10-2（イオン那覇店） 1F",
    "那覇市金城5丁目10-4（イオン那覇店）",
    "那覇市金城5丁目10-2（マックスバリュ若狭店）",
  ]) {
    input.value = q;
    input.oninput();
    assert.deepEqual(latest.places, []);
    assert.match(latest.note, /組み合わせ/);
  }
});
