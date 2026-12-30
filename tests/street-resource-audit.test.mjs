import test from "node:test";
import assert from "node:assert/strict";
import { rideResource, watchMapResources } from "./street-resource-audit.mjs";
test("初期地図・検索は追加通信なし。詳細地図の成功後に同じ地区の共用外形と読込コードのみ許容", () => {
  const base = "https://example.test/okinawa/",
    urls = [];
  const watch = watchMapResources(base, urls),
    blocked = [];
  const cell = "streets/14018-6934.bin",
    district = "settlements/3504-1733.bin";
  const reader = "assets/settlements-abcdef12.js",
    survey = "assets/street-gsi-data-Ts3jdA_j.js";
  const attempt = (path, expected, main = true) => {
    const url = path.startsWith("https://") ? path : base + path;
    watch.request(url, main, false);
    if (expected) blocked.push(url);
    assert.equal(rideResource(url, urls.length - 1, urls), expected, path);
  };
  for (const name of [reader, survey, district]) attempt(name, true);
  watch.response(base + cell, true, 404);
  watch.response(base + cell, false, 200);
  watch.response(base + "streets/14000-6200.bin", true, 200);
  attempt(district, true);
  watch.response(base + cell, true, 200);
  for (const name of [reader, survey, district]) attempt(name, false);
  attempt(district, true, false);
  for (const name of [
    "https://other.test/okinawa/" + district,
    "https://example.test/" + district,
    district + "?x=0",
    "settlements/3502-1736.bin",
    "assets/settlements-injected.js",
    "drive.html",
    "car-0.bin",
    "assets/launcher-abcdef12.js",
    "frontage/3504-1733.bin",
    "lanes/3504-1733.bin",
    "blocks/3504-1733.bin",
  ])
    attempt(name, true);
  watch.request(base, true, true);
  attempt(district, true);
  assert.deepEqual(urls.filter(rideResource), blocked);
});
