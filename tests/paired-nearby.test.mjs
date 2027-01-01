import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { loadDistricts } from "../locality.ts";
import { prepareSearch } from "../explore.ts";
import { loadParks } from "../parking-search.ts";
import { aroundQuery, findAround, parkingAroundQuery, findParkingAround } from "../around-search.ts";
import { searchAt } from "../place-search.ts";

test("公表住所と施設名の両順で、コンビニと駐車場の基準が同じ施設になる", async t => {
  const old = globalThis.window;
  const input = { value: "", isConnected: true, focus() {}, closest() {}, addEventListener() {} };
  t.after(() => {
    input.isConnected = false;
    if (old === undefined) delete globalThis.window;
    else globalThis.window = old;
  });
  globalThis.window = { setTimeout, clearTimeout };
  t.mock.method(globalThis, "fetch", async file => {
    assert.match(file, /^\.\/(?:addresses\/)?[a-z0-9-]+\.bin$/);
    return new Response(readFileSync("public/" + file));
  });
  await loadDistricts();
  assert.equal(await prepareSearch(() => {}), false);
  const from = { lon: 124.2, lat: 24.35 };
  const street = { points: [] };
  const parks = await loadParks();
  const shops = (label, missing = false) =>
    findAround(aroundQuery(label + "の近くのコンビニ"), from, street, undefined, missing);
  const lots = label =>
    findParkingAround(parkingAroundQuery(label + "周辺の駐車場"), from, street, parks, false);
  for (const [name, address] of [
    ["イオン那覇店", "那覇市金城5丁目10-2"],
    ["沖縄コンベンションセンター", "宜野湾市真志喜4丁目3-1"],
    ["宮古空港", "宮古島市平良字下里1657-128"],
    ["宮古島市役所", "宮古島市平良字西里1140"],
    ["ガンガラーの谷", "南城市玉城字前川202"],
    ["琉球大学病院", "宜野湾市字喜友名1076"],
  ]) {
    const plain = shops(name);
    assert.equal(plain.at.name, name, name);
    assert.deepEqual(lots(name).at, plain.at, name);
    for (const pair of [name + " 沖縄県" + address, address + " " + name]) {
      const matched = shops(pair);
      assert.deepEqual(matched.at, plain.at, pair);
      assert.deepEqual(matched.places, plain.places, pair);
      assert.equal(matched.note, plain.note, pair);
      assert.deepEqual(lots(pair).at, plain.at, pair);
      assert.equal(shops(pair, true).at, undefined);
    }
    for (const conflict of [name + " " + address + "9", "〒900-8000 " + address + " " + name]) {
      for (const check of [shops, lots]) {
        const rejected = check(conflict);
        assert.equal(rejected.at, undefined);
        assert.deepEqual(rejected.places, []);
        assert.match(rejected.note, /組み合わせ/);
      }
    }
  }
  let latest;
  searchAt(input, undefined, true, (places, note) => { latest = { q: input.value, places, note }; });
  async function search(q) {
    input.value = q;
    input.oninput();
    const until = Date.now() + 60000;
    while (latest?.q !== q || /確認中|読み込み中/.test(latest.note)) {
      assert.ok(Date.now() < until, q);
      await delay(5);
    }
    return latest;
  }
  const tail = "の近くのコンビニ";
  const original = await search("イオン那覇店" + tail);
  assert.ok(original.places.length);
  const paired = await search("イオン那覇店 沖縄県那覇市金城5丁目10-2" + tail);
  assert.deepEqual(paired.places, original.places);
  assert.equal(paired.note, original.note);
  const rejected = await search("イオン那覇店 沖縄県那覇市金城5丁目10-9" + tail);
  assert.deepEqual(rejected.places, []);
  assert.match(rejected.note, /組み合わせ/);
});
