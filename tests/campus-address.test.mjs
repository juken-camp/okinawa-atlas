import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { catalog } from "../catalog.ts";
import { campusAddress } from "../campus-address.ts";
import { prepareSearch, routeLocation, schoolPoint } from "../explore.ts";
import { searchAt } from "../place-search.ts";

test("全校の正式な校名と掲載住所の両順、郵便番号、県立・私立を確認", () => {
  for (const s of catalog) {
    const listed = { ...schoolPoint(s.index), byAddress: true };
    const formal = (s.isPrivate ? "私立" : "沖縄県立") + s.name.replace(/高校$/, "高等学校");
    const street = s.address.replace("沖縄県", "");
    for (const q of [
      s.name + "　" + s.address, s.address + " " + s.name,
      "日本、〒" + s.contact.postal + " " + s.address + "（" + formal + "）",
      formal + "、" + street,
    ]) {
      assert.deepEqual(campusAddress(q), listed, q);
    }
    for (const q of [s.address, s.name, s.name + "前", s.name + "周辺の駐車場"])
      assert.equal(campusAddress(q), undefined, q);
    for (const q of [street + "9 " + s.name, "〒900-8000 " + street + " " + s.name])
      assert.equal(campusAddress(q), null, q);
  }
});

test("丁目と地番を混同しない。誤った町域・郡・丁目・郵便番号を除外", () => {
  const school = campusAddress("興南高校　沖縄県那覇市古島１丁目７番１号");
  assert.equal(school.name, "興南高校");
  assert.equal(routeLocation(school).campus, true);
  assert.deepEqual(campusAddress("那覇市古島一丁目 7 1 私立興南高等学校"), school);
  assert.deepEqual(campusAddress("興南高校 〒902-0061 那覇市古島1-7-1"), school);
  assert.equal(campusAddress("石垣市新栄町6丁目18 瑞穂MSC高校"), null);
  assert.equal(campusAddress("開邦高校 沖縄県国頭郡南風原町字新川646"), null);
  assert.equal(campusAddress("那覇市松山1-7-1 興南高校"), null);
  assert.equal(campusAddress("那覇市古島1丁目71 興南高校"), null);
  assert.equal(campusAddress("〒902-0062 那覇市古島1-7-1 興南高校"), null);
  assert.ok(!campusAddress("那覇市古島1-7-1 興南高校前"));
  assert.ok(!campusAddress("那覇市古島1-7-1 県立興南高校"));
  assert.ok(!campusAddress("那覇市古島1-7-1 興南"));
});

test("共通の地点検索では学校を表示、周辺の分類や学校単独、駐車場の名前も維持", async t => {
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
  assert.equal(await prepareSearch(() => {}), false);
  let last;
  searchAt(input, undefined, true, (places, note) => { last = { q: input.value, places, note }; });
  async function lookup(q) {
    input.value = q;
    input.oninput();
    const limit = Date.now() + 30000;
    while (last?.q !== q || /確認中|読み込み中/.test(last.note)) {
      assert.ok(Date.now() < limit, q);
      await delay(5);
    }
    return last;
  }
  const exact = "那覇市古島1-7-1 興南高校";
  const result = await lookup(exact);
  assert.deepEqual(result.places, [campusAddress(exact)]);
  assert.match(result.note, /代表点/);
  assert.equal((await lookup("興南高校")).places[0].school, result.places[0].school);
  const bad = "興南高校 沖縄県那覇市古島1-7-9";
  assert.deepEqual((await lookup(bad)).places, []);
  for (const kind of ["コンビニ", "駐車場"]) {
    const suffix = "周辺の" + kind;
    assert.deepEqual((await lookup(exact + suffix)).places, (await lookup("興南高校" + suffix)).places);
    assert.deepEqual((await lookup(bad + suffix)).places, []);
  }
  assert.match((await lookup("那覇空港 駐車場 P1")).places[0].name, /那覇空港P1/);
});
