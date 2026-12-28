import assert from "node:assert/strict";
import { test } from "node:test";
import { bookmarkEditor, placeLibrary } from "../place-library.ts";
import {
  aliasLimit,
  bookmarked,
  canBookmark,
  decodeBook,
  findSaved,
  matchingPlaces,
  placeKey,
  placeLimit,
  putPlace,
} from "../place-book.ts";
import { routeLocation } from "../explore.ts";

const pin = { name: "那覇市 泉崎", kind: "ピン", lat: 26.2126, lon: 127.679 };
test("端末に明示保存できるのは対象域の住所・施設・ピン。現在地や学校調整は含めない", () => {
  for (const v of [
    { kind: "現在地" },
    { kind: "自宅" },
    { kind: "学校側の指定点" },
    { school: 0 },
    { lon: Infinity },
    { lat: NaN },
    { lat: 0 },
    { lat: String(pin.lat) },
    { ref: [] },
    { kind: " " },
    { name: String.fromCharCode(0) },
  ])
    assert.equal(canBookmark({ ...pin, ...v }), false);
  for (const kind of ["住居表示", "地番", "住所", "公園", "宿泊", "ピン"])
    assert.equal(canBookmark({ ...pin, kind }), true);
  assert.deepEqual(decodeBook({}), []);
  assert.deepEqual(
    decodeBook([
      {},
      null,
      { point: pin, alias: [] },
      { point: { kind: "ピン" } },
    ]),
    [],
  );
  const book = putPlace([], { ...pin, extra: "private" }, "  海のホテル  ");
  assert.deepEqual(book, [{ point: pin, alias: "海のホテル" }]);
  assert.deepEqual(routeLocation(bookmarked(book[0])), routeLocation(pin));
  assert.equal(putPlace(book, { ...pin, kind: "現在地" }, "宿"), undefined);
});
test("名前変更後も元の住所・停留所資料と経路の種類を保ち、同じ地点を重複保存しない", () => {
  const stop = { ...pin, name: "県庁北口", kind: "バス停", ref: "47018" };
  const previous = putPlace([], stop, "マイ　バス");
  assert.equal(matchingPlaces(previous, "まいばす").length, 1);
  const renamed = putPlace(previous, bookmarked(previous[0]), "待ち合わせ");
  assert.equal(renamed.length, 1);
  assert.deepEqual(findSaved(renamed, placeKey(stop)), {
    point: stop,
    alias: "待ち合わせ",
  });
  assert.equal(matchingPlaces(renamed, "県庁北口").length, 1);
  assert.deepEqual(routeLocation(bookmarked(renamed[0])), routeLocation(stop));
  assert.equal(bookmarked(renamed[0]).ref, stop.ref);
  assert.equal(matchingPlaces(renamed, "なし").length, 0);
  assert.deepEqual(decodeBook([...renamed, ...previous]), renamed);
});
test("保存上限を超えても古い地点を捨てない・入力を文字として出力する", () => {
  let book = [];
  for (let i = 0; i < placeLimit; i++)
    book = putPlace(book, { ...pin, lat: pin.lat + i * 0.001 }, "宿" + i);
  assert.equal(putPlace(book, { ...pin, lat: 26.5 }, ""), undefined);
  const long = putPlace(book, pin, "あ".repeat(aliasLimit - 1) + "📍");
  assert.equal(long.length, placeLimit);
  assert.equal(long[0].alias.length, aliasLimit - 1);
  const unsafe = putPlace(
    [],
    { ...pin, name: "<script>x</script>" },
    '" ><img src=x>',
  );
  for (const html of [
    placeLibrary(unsafe, pin),
    bookmarkEditor(unsafe[0], true),
  ]) {
    assert.doesNotMatch(html, /<img|<script/);
    assert.match(html, /&lt;img/);
  }
});
