import test from "node:test";
import assert from "node:assert/strict";
import { coordinateSearch } from "../coordinates.ts";
import { areaOf } from "../map-state.ts";
import { routeLocation } from "../explore.ts";

test("pasted coordinates, both orders when unambiguous, match the same pin", () => {
  const p = coordinateSearch("26.21438, 127.67933");
  assert.deepEqual(p.points, [
    {
      kind: "座標",
      name: "26.21438, 127.67933",
      lat: 26.21438,
      lon: 127.67933,
    },
  ]);
  for (const s of [
    "N26.21438 E127.67933",
    "北緯26.21438度 東経127.67933度",
    "２６．２１４３８、１２７．６７９３３",
    "127.67933 / 26.21438",
    "26.21438\n127.67933",
    "26.21438°N,127.67933°E",
    "geo:26.21438,127.67933;u=20",
    "127.67933 26.21438",
  ])
    assert.deepEqual(coordinateSearch(s), p, s);
  for (const [i, s] of [
    "26.215,127.68",
    "26.34141,126.75317",
    "24.805,125.27",
    "24.345,124.16",
  ].entries())
    assert.equal(areaOf(coordinateSearch(s).points[0]), i);
});

test("a user coordinate follows the pin policy, without a facility road substitution", () => {
  const pin = coordinateSearch("26.21438,127.67933").points[0];
  assert.deepEqual(routeLocation(pin), {
    lat: pin.lat,
    lon: pin.lon,
    campus: false,
    facility: false,
  });
  assert.deepEqual(routeLocation(pin), routeLocation({ ...pin, kind: "ピン" }));
  assert.equal(routeLocation({ ...pin, kind: "飲食店" }).facility, true);
});

test("degree minute second input in Japanese and English", () => {
  const ref = coordinateSearch("26°12′51.7″N 127°40′45.5″E");
  assert.ok(Math.abs(ref.points[0].lat - 26.21436111111111) < 1e-10);
  assert.ok(Math.abs(ref.points[0].lon - 127.67930555555555) < 1e-10);
  assert.equal(ref.points[0].name, "26.21436111, 127.67930556");
  for (const s of [
    "北緯26度12分51.7秒　東経127度40分45.5秒",
    "127°40'45.5\"E, 26°12'51.7\"N",
    "26°12’51.7”N / 127°40’45.5”E",
  ])
    assert.deepEqual(coordinateSearch(s), ref, s);
});

test("respect supported island groups, axis labels and angular ranges", () => {
  for (const q of [
    "35.7124,139.752",
    "-26.214,127.679",
    "26.2,-127.68",
    "127.68N 26.21E",
    "26.2N 127.6N",
    "26.2E 127.2E",
    "geo:127.68,26.21",
    "26°12′60″N 127°40′45.5″E",
    "26°60′11″N 127°40′45.5″E",
    "26.2 208.7",
  ]) {
    const res = coordinateSearch(q);
    assert.ok(res.note.length > 4, q);
    assert.deepEqual(res.points, [], q);
  }
});

test("normal place, school, parcel and transit queries are untouched", () => {
  for (const q of [
    "",
    "那覇市泉崎１－１－１",
    "国道58号",
    "20 120",
    "120",
    "0.2",
    "N高校",
    "0120-123-456",
    "26.212,127.679 初めて",
    "26.2,127.679,108.2",
    "26.21;127.67",
    "https://example.org/?q=26.2,127.6",
    "26.2" + " ".repeat(124) + "127.67933",
  ])
    assert.equal(coordinateSearch(q), undefined, q);
});
