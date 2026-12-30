import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { findPlaces, prepareSearch } from "../explore.ts";
import { loadDistricts } from "../locality.ts";
import { meetingPlace } from "../meeting.ts";
import { namedParks } from "../parking-search.ts";
import { searchAt } from "../place-search.ts";

test("駐車場名は全文と種類で照合し、同名の別地点や番地を混同しない", () => {
  const a = { name: "テストＡ店 駐車場", kind: "駐車場", lon: 127.7, lat: 26.2 };
  const b = { ...a, lon: 127.8 };
  const candidates = [
    { ...a, kind: "バス停" }, a, { ...a, name: "テストＡ店 第２駐車場" },
    { ...a, name: "テストＡ店 駐車場入口" }, b,
  ];
  assert.deepEqual(namedParks("ﾃｽﾄa店駐車場", candidates), [a, b]);
  for (const query of [
    "てすとＡ店", "テストＡ店駐車場の近く", "テストＡ店駐車場 周辺",
    "テストＡ店駐車場 無料", "テストＡ店駐車場 1-2-3", "1-2-3 テストＡ店駐車場",
  ]) assert.deepEqual(namedParks(query, candidates), [], query);
});

test("登録駐車場の名前を別施設の周辺検索で上書きしない", async (t) => {
  const old = globalThis.window;
  globalThis.window = { setTimeout, clearTimeout };
  t.after(() => {
    if (old === undefined) delete globalThis.window;
    else globalThis.window = old;
  });
  t.mock.method(globalThis, "fetch", async path => {
    assert.match(path, /^\.\/(?:addresses\/)?[a-z0-9-]+\.bin$/);
    return new Response(readFileSync("public/" + path));
  });
  await loadDistricts();
  assert.equal(await prepareSearch(() => {}), false);
  const ref = meetingPlace("a04");
  const input = { isConnected: true, value: "", addEventListener() {}, closest() {}, focus() {} };
  t.after(() => { input.isConnected = false; });
  let last;
  searchAt(input, ref, false, (places, note) => { last = { places, note, query: input.value }; });
  const search = async query => {
    const until = Date.now() + 30000;
    input.value = query;
    input.oninput();
    while (last?.query !== query || /確認中|読み込み中/.test(last.note)) {
      assert.ok(Date.now() < until, query);
      await delay(4);
    }
    return last;
  };
  for (const query of ["丸隆そば駐車場", "丸隆そば　駐車場", "Takedive駐車場"]) {
    const [expected] = findPlaces(query, ref);
    assert.equal(expected.kind, "駐車場");
    assert.equal(expected.name.replace(/\s/g, ""), query.replace(/\s/g, ""));
    const result = await search(query);
    assert.deepEqual(result.places, [expected], query);
    assert.match(result.note, /名称.*利用制限/);
    assert.doesNotMatch(result.note, /半径/);
  }
  for (const query of ["丸隆そば駐車場 周辺", "丸隆そば駐車場の近く", "丸隆そば付近の駐車場"]) {
    const { places, note } = await search(query);
    assert.match(note, /丸隆そばの半径.*提携は未確認/, query);
    assert.ok(places.length && places.every(p => p.amenity));
  }
  for (const filter of ["無料", "有料", "車いす", "EV充電", "24時間", "公営"]) {
    const { places, note } = await search("丸隆そば駐車場 " + filter);
    assert.doesNotMatch(note, /名称の検索/);
    assert.ok(places.every(p => p.kind === "駐車場" && p.amenity));
  }
  const { places } = await search("セブンイレブン駐車場");
  assert.equal(places.length, 2);
  assert.ok(places.every(p => p.name === "セブンイレブン駐車場"));
  assert.notEqual(places[0].lon, places[1].lon);
  const audited = await search("那覇空港 駐車場");
  assert.ok(audited.places.length && audited.places.every(p => p.amenity));
  assert.doesNotMatch(audited.note, /名称の検索/);
});
